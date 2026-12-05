"""The Activity page's data (Phase 4, observability): read-only sums over what is already logged.

- Cost is only what was recorded: `app.yggdras_runs.cost_usd`. Phone chat runs record tokens
  (`app.agent_steps`), never a price, so they show tokens; no cost is ever estimated here.
- No request text, reply, note content or call summary leaves this endpoint: only source,
  route, agent and skill names, counts, durations, times and a short error line.
- "Today" starts at the phone's local midnight (`day_start`, sent by the phone), so the
  server needs no time-zone database. The window is the last `days` days.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query

ERROR_CHARS = 80
FAILURES = 10

# One row per group: kind, name, runs, failures, median duration, last run.
GROUPS = """
WITH pipeline AS (
  SELECT * FROM app.yggdras_runs WHERE created_at >= %(since)s
), chat AS (
  SELECT agent_id, state, created_at, finished_at,
         CASE WHEN chat_request_id IS NOT NULL THEN 'chat'
              WHEN note_event_id IS NOT NULL THEN 'note event' ELSE 'handoff' END AS lane
  FROM app.agent_runs WHERE created_at >= %(since)s
)
SELECT 'source' AS kind, source AS name, count(*) AS runs,
       count(*) FILTER (WHERE error <> '') AS failures,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) AS median_ms,
       max(created_at) AS last_run
FROM pipeline GROUP BY source
UNION ALL
SELECT 'skill', skill, count(DISTINCT p.id), count(DISTINCT p.id) FILTER (WHERE p.error <> ''),
       percentile_cont(0.5) WITHIN GROUP (ORDER BY p.latency_ms), max(p.created_at)
FROM pipeline p,
     jsonb_array_elements(CASE WHEN jsonb_typeof(p.steps) = 'array'
                               THEN p.steps ELSE '[]' END) step,
     jsonb_array_elements_text(CASE WHEN jsonb_typeof(step->'skills') = 'array'
                                    THEN step->'skills' ELSE '[]' END) skill
GROUP BY skill
UNION ALL
SELECT 'agent', agent_id || ' · ' || lane, count(*), count(*) FILTER (WHERE state = 'failed'),
       percentile_cont(0.5) WITHIN GROUP (
         ORDER BY extract(epoch FROM finished_at - created_at) * 1000)
         FILTER (WHERE finished_at IS NOT NULL),
       max(created_at)
FROM chat GROUP BY agent_id, lane
ORDER BY last_run DESC
"""

FAILED = """
SELECT * FROM (
  SELECT created_at AS at, 'source' AS kind, source || ' · ' || route AS name, error
  FROM app.yggdras_runs WHERE created_at >= %(since)s AND error <> ''
  UNION ALL
  SELECT created_at, 'agent', agent_id, error
  FROM app.agent_runs WHERE created_at >= %(since)s AND state = 'failed'
) failed ORDER BY at DESC LIMIT %(limit)s
"""

TOTALS = """
SELECT
  (SELECT coalesce(sum(cost_usd), 0) FROM app.yggdras_runs
     WHERE created_at >= %(day)s) AS cost_today,
  (SELECT coalesce(sum(cost_usd), 0) FROM app.yggdras_runs
     WHERE created_at >= %(since)s) AS cost_window,
  (SELECT coalesce(sum(input_tokens + output_tokens), 0) FROM app.agent_steps
     WHERE created_at >= %(day)s) AS tokens_today,
  (SELECT coalesce(sum(input_tokens + output_tokens), 0) FROM app.agent_steps
     WHERE created_at >= %(since)s) AS tokens_window,
  (SELECT count(*) FROM app.calls WHERE created_at >= %(day)s) AS calls_today,
  (SELECT count(*) FROM app.calls WHERE created_at >= %(day)s
     AND answered_at IS NOT NULL) AS answered_today,
  (SELECT count(*) FROM app.calls WHERE created_at >= %(since)s) AS calls_window,
  (SELECT count(*) FROM app.calls WHERE created_at >= %(since)s
     AND answered_at IS NOT NULL) AS answered_window
"""


def short(error: str) -> str:
    """The first line of an error, cut short: enough to recognise it, never a payload."""
    text = (error or "").strip()
    line = text.splitlines()[0] if text else ""
    return line if len(line) <= ERROR_CHARS else line[: ERROR_CHARS - 1] + "…"


def activity(database, day_start: datetime | None, days: int, now: datetime | None = None):
    now = now or datetime.now(UTC)
    if day_start is None:  # no phone clock given: UTC midnight
        day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    if day_start.tzinfo is None:
        raise HTTPException(422, "day_start needs a time-zone offset.")
    if not now - timedelta(hours=50) <= day_start <= now + timedelta(hours=26):
        raise HTTPException(422, "day_start must be today's local midnight.")
    since = min(now - timedelta(days=days), day_start)
    params = {"day": day_start, "since": since, "limit": FAILURES}
    with database.connect() as db:
        totals = db.execute(TOTALS, params).fetchone()
        groups = db.execute(GROUPS, params).fetchall()
        failed = db.execute(FAILED, params).fetchall()
    return {
        "day_start": day_start.isoformat(),
        "since": since.isoformat(),
        "days": days,
        "cost_usd": {"today": float(totals["cost_today"]), "window": float(totals["cost_window"])},
        "tokens": {"today": int(totals["tokens_today"]), "window": int(totals["tokens_window"])},
        "calls": {
            "today": totals["calls_today"],
            "answered_today": totals["answered_today"],
            "window": totals["calls_window"],
            "answered_window": totals["answered_window"],
        },
        "groups": [
            {
                "kind": g["kind"],
                "name": g["name"],
                "runs": g["runs"],
                "failures": g["failures"],
                "median_ms": None if g["median_ms"] is None else round(g["median_ms"]),
                "last_run": g["last_run"].isoformat(),
            }
            for g in groups
        ],
        "failures": [
            {
                "at": f["at"].isoformat(),
                "kind": f["kind"],
                "name": f["name"],
                "error": short(f["error"]),
            }
            for f in failed
        ],
    }


def activity_router(database, session) -> APIRouter:
    """GET /v1/activity: read-only, behind the same sign-in as every other route."""
    router = APIRouter(prefix="/v1/activity")
    authenticated = Depends(session)

    @router.get("")
    def read(
        day_start: datetime | None = None,
        days: int = Query(7, ge=1, le=31),
        _=authenticated,
    ):
        return activity(database, day_start, days)

    return router
