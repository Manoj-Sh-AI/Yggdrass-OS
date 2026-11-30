"""Yggdras's daily log (Manoj, 2026-11-29): what Yggdras did today, as a brain note.

Built by code from the day's records (calls, what was started or removed on them, tasks
completed, changes Manoj approved or cancelled); no model call. The Today page shows it as
a card; it is written into the "Yggdras log" folder only when Manoj presses Push to brain
(principle 4: nothing enters the brain without approval).
"""

from __future__ import annotations

import json
import re
from datetime import UTC, date, datetime, time, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field

from . import call_work
from .planning_models import Model

FOLDER = "20-yggdras-log"
LOG_SLUG = re.compile(r"^yggdras-log-\d{4}-\d{2}-\d{2}$")
OUTCOME = {"started": "started", "removed": "removed", "completed": "done", "snoozed": "snoozed",
           "not_done": "not done", "not_answered": "not answered"}  # fmt: skip


def _window(day: date, timezone: str):
    zone = ZoneInfo(timezone)
    start = datetime.combine(day, time.min, zone)
    return start.astimezone(UTC), (start + timedelta(days=1)).astimezone(UTC)


def collect(db, day: date, timezone: str) -> dict:
    start, end = _window(day, timezone)
    calls = db.execute(
        "SELECT state, reason FROM app.calls WHERE created_at >= %s AND created_at < %s "
        "ORDER BY created_at",
        (start, end),
    ).fetchall()
    outcomes = db.execute(
        "SELECT o.outcome, o.item_kind, coalesce(e.title, t.title, '') AS title "
        "FROM app.item_outcomes o LEFT JOIN app.calendar_events e ON e.id=o.item_id "
        "LEFT JOIN app.tasks t ON t.id=o.item_id WHERE o.at >= %s AND o.at < %s ORDER BY o.at",
        (start, end),
    ).fetchall()
    done = db.execute(
        "SELECT title FROM app.tasks WHERE completed_at >= %s AND completed_at < %s "
        "ORDER BY completed_at",
        (start, end),
    ).fetchall()
    decisions = db.execute(
        "SELECT state, payload->>'operation' AS operation FROM app.agent_proposals "
        "WHERE resolved_at >= %s AND resolved_at < %s AND state IN ('accepted','dismissed') "
        "ORDER BY resolved_at",
        (start, end),
    ).fetchall()
    return {"calls": calls, "outcomes": outcomes, "done": done, "decisions": decisions}


def facts(data: dict) -> list[str]:
    out = []
    calls = data["calls"]
    if calls:
        answered = sum(c["state"] in ("answered", "ended") for c in calls)
        missed = sum(c["state"] in ("missed", "declined", "expired") for c in calls)
        out.append(f"Rang {len(calls)} call(s): {answered} answered, {missed} missed or declined")
    for o in data["outcomes"]:
        title = o["title"] or o["item_kind"]
        out.append(f"{title}: {OUTCOME.get(o['outcome'], o['outcome'])} on a call")
    if data["done"]:
        out.append("Tasks completed: " + ", ".join(t["title"] for t in data["done"][:12]))
    accepted = sum(d["state"] == "accepted" for d in data["decisions"])
    dismissed = len(data["decisions"]) - accepted
    if data["decisions"]:
        out.append(f"Changes proposed in chat: {accepted} approved, {dismissed} cancelled")
    return out


def note(day: date, lines: list[str], written: list[str] | None = None) -> dict:
    """The log note. `written` is the fact lines as stored (with [[mentions]]); the card
    shows the plain `lines`."""
    slug = f"yggdras-log-{day.isoformat()}"
    title = f"Yggdras log · {day.strftime('%d %b %Y')}"
    summary = (
        f"What Yggdras did on {day.strftime('%A %d %B %Y')}."
        if lines
        else f"A quiet day for Yggdras on {day.strftime('%A %d %B %Y')}: nothing to report."
    )
    text = "\n".join(
        [
            "---",
            f"id: {json.dumps(slug)}",
            f"slug: {slug}",
            f"name: {json.dumps(title)}",
            "type: concept",
            f"area: {json.dumps(FOLDER)}",
            f"description: {json.dumps(summary)}",
            "aliases: []",
            f"created: {day.isoformat()}",
            f"updated: {day.isoformat()}",
            "---",
            "",
            "## Summary",
            "",
            summary,
            "",
            "## Facts",
            "",
            *[f"- {line} (src: yggdras-log, {day.isoformat()})" for line in (written or lines)],
            "",
            "## Links",
            "",
        ]
    )
    return {"slug": slug, "title": title, "summary": summary, "facts": lines, "text": text}


def weave(database, notes, slug: str, day: date, timezone: str, catalogue: list[dict]):
    """Join the log to the mesh (Manoj, 2026-11-30): about the notes and hubs the day's
    work touched and the day's journal; the previous log precedes it. Returns the targets."""
    start, end = _window(day, timezone)
    with database.connect() as db:
        targets = call_work.day_targets(db, start, end)
    linked = call_work.link_about(
        notes,
        catalogue,
        slug,
        [*targets, call_work.journal_slug(day)],
        call_work.outgoing(notes, slug),
    )
    call_work.chain(notes, catalogue, slug, LOG_SLUG)
    return linked


class Push(Model):
    key: str = Field(default_factory=lambda: uuid4().hex, max_length=100)
    day: date
    timezone: str = Field(default="Europe/Berlin", max_length=64)


def daily_log_router(database, notes, session):
    router = APIRouter(prefix="/v1/application/daily-log", dependencies=[Depends(session)])

    def build(day: date, timezone: str):
        try:
            ZoneInfo(timezone)
        except Exception:  # noqa: BLE001 -- any bad name is the caller's mistake
            raise HTTPException(422, "Choose a named timezone.") from None
        with database.connect() as db:
            return note(day, facts(collect(db, day, timezone)))

    def in_brain(slug: str) -> bool:
        """True once the day's log is a note, so the card stops offering it (2026-11-30)."""
        from .notes_proxy import NotesError, slug_path

        try:
            notes.http.call("GET", slug_path(slug))
        except NotesError:  # 404, or the Brain is down: offer the card; Push says why
            return False
        return True

    @router.get("")
    def preview(day: date, timezone: str = "Europe/Berlin"):
        log = build(day, timezone)
        return {**log, "pushed": in_brain(log["slug"])}

    @router.post("/push")
    def push(body: Push):
        log = build(body.day, body.timezone)
        if in_brain(log["slug"]):  # pressed twice, or on two devices: already there
            return {"pushed": True, "slug": log["slug"], "note": {}}
        try:
            catalogue = call_work._catalogue(notes)
        except Exception:  # noqa: BLE001 -- no mentions or links; the note still lands
            catalogue = []
        written = [call_work.with_mentions(line, catalogue, {log["slug"]}) for line in log["facts"]]
        log = note(body.day, log["facts"], written)
        out = notes.create("daily-log", log["text"], log["slug"])
        try:
            weave(database, notes, log["slug"], body.day, body.timezone, catalogue)
        except Exception:  # noqa: BLE001, S110 -- links are a bonus; the log is saved
            pass
        return {"pushed": True, "slug": log["slug"], "note": (out or {}).get("note", {})}

    return router
