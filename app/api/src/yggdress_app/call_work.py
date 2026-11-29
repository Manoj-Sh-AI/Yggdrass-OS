"""What a reminder call does to Manoj's work, directly (Manoj, 2026-11-29).

- "Start it" on an event starts a timer: the event's work is a task linked to the event
  (event_task_links), created once, and started (an execution session), so time is counted
  and Today/Tasks show it in progress. Another running task is paused first.
- "Done" / "I didn't do it" records the outcome; a running timer stops (done) or pauses.
- "Move it to 15:00" moves the event.
- Everything decided or told on a call goes into the day's journal note (folder Journal),
  through the Brain's own writes, so it shows in Notes and on the graph.
"""

from __future__ import annotations

import json
from datetime import date, datetime

from fastapi import HTTPException

JOURNAL_FOLDER = "21-journal"


# ---------------------------------------------------------------- timers


def event_task(db, item, run_command) -> dict:
    """The task carrying an event's work: the linked open one, or a new one, linked."""
    row = db.execute(
        "SELECT t.* FROM app.event_task_links l JOIN app.tasks t ON t.id=l.task_id "
        "WHERE l.event_id=%s AND NOT t.done AND t.state<>'skipped' ORDER BY t.created_at LIMIT 1",
        (item["id"],),
    ).fetchone()
    if row:
        return row
    minutes = max(5, int((item["ends_at"] - item["starts_at"]).total_seconds() // 60))
    # to_jsonb: works before migration 047 adds the column (expand-contract).
    event = db.execute(
        "SELECT to_jsonb(e)->>'area' AS area FROM app.calendar_events e WHERE id=%s",
        (item["id"],),
    ).fetchone()
    made = run_command(
        db,
        "task.create",
        None,
        None,
        {
            "title": item["title"][:180],
            "objective": (item.get("description") or item["title"])[:2000],
            "description": "",
            "area": (event or {}).get("area") or "cross",
            "due_date": item["starts_at"].astimezone(_zone(item)).date().isoformat(),
            "estimated_minutes": min(minutes, 1440),
            "timezone": item.get("timezone") or "Europe/Berlin",
        },
    )
    db.execute(
        "INSERT INTO app.event_task_links(event_id,task_id) VALUES (%s,%s) ON CONFLICT DO NOTHING",
        (item["id"], made["id"]),
    )
    return db.execute("SELECT * FROM app.tasks WHERE id=%s", (made["id"],)).fetchone()


def start_timer(db, task) -> str | None:
    """Start the task's timer; pause another running task first. Returns its title, if any."""
    from .planning import execute_task
    from .planning_models import ExecutionInput

    paused = None
    if task["state"] == "in_progress":
        return None
    other = db.execute(
        "SELECT t.* FROM app.tasks t JOIN app.execution_sessions s ON s.task_id=t.id "
        "WHERE s.ended_at IS NULL AND t.id<>%s LIMIT 1 FOR UPDATE OF t",
        (task["id"],),
    ).fetchone()
    if other:
        execute_task(db, other, ExecutionInput(action="pause"))
        paused = other["title"]
    fresh = db.execute("SELECT * FROM app.tasks WHERE id=%s FOR UPDATE", (task["id"],)).fetchone()
    action = "resume" if fresh["state"] == "paused" else "start"
    execute_task(db, fresh, ExecutionInput(action=action))
    return paused


def finish(db, task, did_it: bool) -> None:
    """Done: complete the task (its timer stops). Not done: pause a running timer."""
    from .planning import execute_task
    from .planning_models import ExecutionInput

    if task is None or task["done"]:
        return
    if did_it:
        execute_task(db, task, ExecutionInput(action="complete"))
    elif task["state"] == "in_progress":
        execute_task(db, task, ExecutionInput(action="pause"))


def linked_task(db, item):
    if item.get("task_id"):
        return db.execute(
            "SELECT * FROM app.tasks WHERE id=%s FOR UPDATE", (item["task_id"],)
        ).fetchone()
    return db.execute(
        "SELECT t.* FROM app.event_task_links l JOIN app.tasks t ON t.id=l.task_id "
        "WHERE l.event_id=%s ORDER BY t.done, t.created_at DESC LIMIT 1 FOR UPDATE OF t",
        (item["id"],),
    ).fetchone()


def move_event(db, item, when: str, run_command) -> dict:
    """Move an event to a new start ("15:00" today, or "YYYY-MM-DDTHH:MM"), same length."""
    zone = _zone(item)
    text = when.strip()
    try:
        if len(text) <= 5:
            # "HH:MM" means today (Manoj's day now), not the event's old day.
            hour, minute = (int(x) for x in text.split(":"))
            today = datetime.now(zone)
            new = today.replace(hour=hour, minute=minute, second=0, microsecond=0)
        else:
            new = datetime.fromisoformat(text).replace(tzinfo=zone)
    except (ValueError, TypeError):
        raise HTTPException(422, "Say the new time like 15:00.") from None
    length = item["ends_at"] - item["starts_at"]
    row = db.execute(
        "SELECT version FROM app.calendar_events WHERE id=%s", (item["id"],)
    ).fetchone()
    run_command(
        db,
        "event.update",
        item["id"],
        row["version"],
        {"title": item["title"], "description": item.get("description") or "",
         "start": new.replace(tzinfo=None).isoformat(timespec="minutes"),
         "end": (new + length).replace(tzinfo=None).isoformat(timespec="minutes"),
         "timezone": str(zone)},
    )  # fmt: skip
    return {"moved": True, "starts": new.strftime("%A %H:%M")}


# ---------------------------------------------------------------- the journal


def journal_slug(day: date) -> str:
    return f"journal-{day.isoformat()}"


def journal_text(day: date) -> str:
    title = f"Journal · {day.strftime('%d %b %Y')}"
    slug = journal_slug(day)
    return "\n".join(
        [
            "---",
            f"id: {json.dumps(slug)}",
            f"slug: {slug}",
            f"name: {json.dumps(title)}",
            "type: concept",
            f"area: {json.dumps(JOURNAL_FOLDER)}",
            f"description: {json.dumps('What I did and said on ' + day.strftime('%A %d %B %Y'))}",
            "aliases: []",
            f"created: {day.isoformat()}",
            f"updated: {day.isoformat()}",
            "---",
            "",
            "## Summary",
            "",
            f"My day, {day.strftime('%A %d %B %Y')}, as I told Yggdras.",
            "",
            "## Facts",
            "",
            "## Links",
            "",
        ]
    )


def journal(notes, day: date, line: str) -> bool:
    """Append one line to the day's journal note (made the first time). False if the Brain
    could not be reached: the call goes on; the line is kept on the call record anyway."""
    if notes is None or not line.strip():
        return False
    slug = journal_slug(day)
    fact = " ".join(line.split()).rstrip(".")[:600]
    fact = f"{fact}. (src: call, {day.isoformat()})"
    try:
        try:
            notes.http.call("GET", f"note/{slug}")
        except Exception:  # noqa: BLE001 -- not there yet: make today's journal
            notes.create("call-journal", journal_text(day), slug)
        notes.http.call("POST", f"note/{slug}/add-fact", {"line": fact})
        return True
    except Exception:  # noqa: BLE001 -- the Brain is down: never break the call for it
        return False


def _zone(item):
    from zoneinfo import ZoneInfo

    return ZoneInfo((item or {}).get("timezone") or "Europe/Berlin")
