"""Yggdras's daily log (Manoj, 2026-11-29): what Yggdras did today, as a brain note.

Built by code from the day's records (calls, what was started or removed on them, tasks
completed, changes Manoj approved or cancelled); no model call. The Today page shows it as
a card; it is written into the "Yggdras log" folder only when Manoj presses Push to brain
(principle 4: nothing enters the brain without approval).
"""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, time, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field

from .planning_models import Model

FOLDER = "20-yggdras-log"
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


def note(day: date, lines: list[str]) -> dict:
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
            *[f"- {line} (src: yggdras-log, {day.isoformat()})" for line in lines],
            "",
            "## Links",
            "",
        ]
    )
    return {"slug": slug, "title": title, "summary": summary, "facts": lines, "text": text}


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

    @router.get("")
    def preview(day: date, timezone: str = "Europe/Berlin"):
        return build(day, timezone)

    @router.post("/push")
    def push(body: Push):
        log = build(body.day, body.timezone)
        out = notes.create("daily-log", log["text"], log["slug"])
        return {"pushed": True, "slug": log["slug"], "note": (out or {}).get("note", {})}

    return router
