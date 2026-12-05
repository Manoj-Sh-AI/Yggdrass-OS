"""The skill-improvement cycle: flag (free) and the weekly budgeted run around it.

rationale/decisions/20261205-skill-improvement-loop.md (Manoj, 2026-12-05). Flagging is
deterministic code over the last 7 days of `app.yggdras_runs` and `app.yggdras_feedback`; no
model is called. A run is flagged, for each skill it used, when the checker stopped it, it
errored, a card from it was rejected with a correction, or its cost or step count is more
than 3x that skill's median in the window. A skill with 3 or more flagged runs and no open
`skill.improve` card is a candidate for the paid step (skill_improve.py).

The cycle is logged in `app.scheduled_jobs` (kind `skill-improve`): its outcome and spend,
never request text. The week's spend across cycles is summed from those rows; the cap is
$0.50 and it is a hard stop.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from statistics import median

from psycopg.types.json import Jsonb

WINDOW = timedelta(days=7)
THRESHOLD = 3  # flagged runs before a skill gets a proposal
OUTLIER = 3.0  # x the skill's median cost or step count
CAP_USD = 0.50  # per weekly cycle, all cycles of the ISO week together
KIND = "skill-improve"
log = logging.getLogger(__name__)


def skills_of(run: dict) -> list[str]:
    """The skills a run used, from its recorded steps."""
    return sorted({s for step in run.get("steps") or [] for s in step.get("skills") or []})


def flag(runs: list[dict], rejected: set[str]) -> dict[str, list[dict]]:
    """Flagged runs grouped by skill: `{skill: [{"run": id, "reasons": [...]}]}`."""
    used: dict[str, list[dict]] = {}
    for run in runs:
        for skill in skills_of(run):
            used.setdefault(skill, []).append(run)
    out: dict[str, list[dict]] = {}
    for skill, group in sorted(used.items()):
        cost = median(float(r["cost_usd"]) for r in group)
        steps = median(len(r["steps"]) for r in group)
        for run in group:
            reasons = [name for name, hit in (
                ("checker", run["checker_stopped"]), ("error", bool(run["error"])),
                ("rejected", str(run["id"]) in rejected),
                ("cost", cost > 0 and float(run["cost_usd"]) > OUTLIER * cost),
                ("steps", steps > 0 and len(run["steps"]) > OUTLIER * steps)) if hit]  # fmt: skip
            if reasons:
                out.setdefault(skill, []).append({"run": str(run["id"]), "reasons": reasons})
    return out


def survey(db, now: datetime) -> dict:
    """The window's flags, and the skills that clear the threshold with no open proposal.
    Runs older than a skill's last decided proposal do not count again for that skill."""
    since = now - WINDOW
    runs = db.execute("SELECT id,steps,cost_usd,checker_stopped,error,created_at FROM "
                      "app.yggdras_runs WHERE created_at > %s ORDER BY created_at",
                      (since,)).fetchall()  # fmt: skip
    rejected = {str(r["run_id"]) for r in db.execute(
        "SELECT DISTINCT f.run_id FROM app.yggdras_feedback f JOIN app.yggdras_runs r "
        "ON r.id=f.run_id WHERE r.created_at > %s AND f.decision='rejected' "
        "AND f.correction<>''", (since,)).fetchall()}  # fmt: skip
    decided = {r["skill"]: r for r in db.execute(
        "SELECT payload->'data'->>'skill' AS skill, bool_or(state='pending') AS open, "
        "max(coalesce(resolved_at,created_at)) AS at FROM app.agent_proposals "
        "WHERE payload->>'operation'='skill.improve' GROUP BY 1").fetchall()}  # fmt: skip
    when = {str(r["id"]): r["created_at"] for r in runs}
    flagged, candidates, open_ = flag(runs, rejected), [], []
    for skill, items in list(flagged.items()):
        past = decided.get(skill)
        if past and past["open"]:
            open_.append(skill)
            continue
        if past:
            items = flagged[skill] = [i for i in items if when[i["run"]] > past["at"]]
        if len(items) >= THRESHOLD:
            candidates.append(skill)
    return {"flagged": {k: v for k, v in flagged.items() if v}, "candidates": candidates,
            "open": open_}  # fmt: skip


@dataclass
class Budget:
    """The week's spend against the cap. A call whose estimate could cross it is not made."""

    cap: float
    spent: float = 0.0
    stopped: bool = False
    on_charge: Callable[[float], None] | None = None

    def allows(self, estimate: float) -> bool:
        if self.stopped or self.spent >= self.cap or self.spent + max(estimate, 0.0) > self.cap:
            self.stopped = True
        return not self.stopped

    def charge(self, usage: list[dict]) -> None:
        """Add the recorded cost of model calls (orchestration usage rows)."""
        self.spent = round(self.spent + sum(float(u.get("cost", 0)) for u in usage), 6)
        if self.on_charge:
            self.on_charge(self.spent)
        if self.spent >= self.cap:
            self.stopped = True


def week_of(now: datetime) -> str:
    year, week, _ = now.astimezone(UTC).isocalendar()
    return f"{year}-W{week:02d}"


def week_start(now: datetime) -> datetime:
    day = now.astimezone(UTC)
    return datetime(day.year, day.month, day.day, tzinfo=UTC) - timedelta(days=day.weekday())


def run_cycle(state, *, now: datetime | None = None, key: str | None = None,
              improve: Callable | None = None) -> dict:  # fmt: skip
    """One cycle: flag, then propose for each candidate within the budget (skill_improve.py,
    or *improve* in tests). With *key* (the weekly one) a cycle runs at most once per key."""
    if improve is None:
        from .skill_improve import improve
    now = now or datetime.now(UTC)
    cycle = uuid.uuid4()
    with state.database.connect() as db:
        job = db.execute(
            "INSERT INTO app.scheduled_jobs(kind,payload,run_at,available_at,dedupe_key,"
            "source_ref,status) VALUES (%s,%s,%s,%s,%s,'skills','running') "
            "ON CONFLICT(dedupe_key) DO NOTHING RETURNING id",
            (KIND, Jsonb({"cycle": str(cycle), "spent_usd": 0}), now, now,
             key or f"{KIND}:manual:{cycle}"),
        ).fetchone()  # fmt: skip
        if job is None:
            return {"ran": False, "reason": "This week's cycle already ran."}
        before = db.execute(
            "SELECT coalesce(sum((payload->>'spent_usd')::numeric),0) AS usd FROM "
            "app.scheduled_jobs WHERE kind=%s AND run_at >= %s AND id<>%s",
            (KIND, week_start(now), job["id"])).fetchone()["usd"]  # fmt: skip
        found = survey(db, now)

    def record(spent: float) -> None:
        with state.database.connect() as db:
            db.execute("UPDATE app.scheduled_jobs SET payload=payload||%s WHERE id=%s",
                       (Jsonb({"spent_usd": round(spent - float(before), 6)}), job["id"]))  # fmt: skip

    budget = Budget(CAP_USD, float(before), on_charge=record)
    proposals, problem = [], ""
    try:
        for skill in found["candidates"]:
            if not budget.allows(0.0):
                break
            proposals.append(improve(state, skill, found["flagged"][skill], budget, cycle))
    except Exception as exc:  # noqa: BLE001 - the cycle logs a failure class, never a trace
        problem = type(exc).__name__
    spent = round(budget.spent - float(before), 6)
    outcome = (f"{len(found['flagged'])} flagged, {len(found['candidates'])} candidate(s), "
               f"{sum(1 for p in proposals if p.get('card'))} card(s), ${spent:.4f}"
               + (", budget reached" if budget.stopped else "")
               + (f", failed ({problem})" if problem else ""))  # fmt: skip
    with state.database.connect() as db:
        db.execute("UPDATE app.scheduled_jobs SET status=%s,outcome=%s,payload=payload||%s "
                   "WHERE id=%s", ("failed" if problem else "done", outcome,
                   Jsonb({"spent_usd": spent}), job["id"]))  # fmt: skip
    log.info("Skill improvement cycle: %s", outcome)
    return {"ran": True, "cycle": str(cycle), "flagged": {k: len(v) for k, v in
            found["flagged"].items()}, "candidates": found["candidates"], "open": found["open"],
            "proposals": proposals, "spent_usd": spent, "budget_reached": budget.stopped,
            "outcome": outcome}  # fmt: skip


def weekly(state) -> Callable[[datetime], dict]:
    """The scheduler's hook: the cycle of the current ISO week, once."""

    def run(now: datetime) -> dict | None:
        try:
            return run_cycle(state, now=now, key=f"{KIND}:{week_of(now)}")
        except Exception as exc:  # noqa: BLE001 - its own thread: log the class, never a trace
            log.error("Skill improvement cycle failed (%s)", type(exc).__name__)
            return None

    return run
