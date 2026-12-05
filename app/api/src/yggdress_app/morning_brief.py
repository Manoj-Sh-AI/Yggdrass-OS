"""The morning brief rides on the first call of the day (Manoj, 2026-12-05).

"The first call of the day should be the morning briefing call": whichever call he answers
first that day (usually the wake-up call) opens with today's plan before its own reason.
The day is his phone's day: the call timezone follows the phone (it is synced when the app
opens). Built by free code from the app's own rows, so it never invents an item or a number.
"""

from __future__ import annotations

from datetime import UTC, datetime, time
from zoneinfo import ZoneInfo

SHOWN = 3  # items read out per list; the rest are counted


def first_call_today(db, call_id, zone: str, now: datetime) -> bool:
    """True when no other call was answered since local midnight."""
    tz = ZoneInfo(zone)
    midnight = datetime.combine(now.astimezone(tz).date(), time(0), tz)
    row = db.execute(
        "SELECT 1 FROM app.calls WHERE id<>%s AND answered_at IS NOT NULL AND answered_at>=%s "
        "LIMIT 1",
        (call_id, midnight),
    ).fetchone()
    return row is None


def _names(items, key) -> str:
    named = [f"{i['title']}{key(i)}" for i in items[:SHOWN]]
    more = len(items) - len(named)
    if more > 0:
        named.append(f"{more} more")
    if len(named) == 1:
        return named[0]
    return ", ".join(named[:-1]) + " and " + named[-1]


def spoken(agenda: dict) -> str:
    """Today's plan in two or three short spoken sentences: events and tasks side by side,
    with the same weight (Manoj, 2026-12-05)."""
    day = agenda["today"][8:10]  # the agenda also holds tomorrow; "Sat 05 Dec 09:00"
    events = [e for e in agenda["events"] if e["starts"].split(" ")[1] == day]
    tasks = [t for t in agenda["open_tasks"] if t.get("due") == agenda["today"]]
    overdue = [t for t in agenda["open_tasks"] if t.get("overdue")]
    parts = []
    if events:
        noun = "event" if len(events) == 1 else "events"
        when = lambda e: f" at {e['starts'][-5:]}"
        parts.append(f"Today you have {len(events)} {noun}: {_names(events, when)}.")
    else:
        parts.append("No events today.")
    if tasks:
        noun = "task" if len(tasks) == 1 else "tasks"
        parts.append(f"{len(tasks)} {noun} due today: {_names(tasks, lambda t: '')}.")
    if overdue:
        parts.append(f"Still open from earlier: {_names(overdue, lambda t: '')}.")
    if not tasks and not overdue:
        parts.append("No tasks due.")
    return " ".join(parts)


def with_brief(opening: str, brief: str | None) -> str:
    """The brief goes right after the greeting, before the call's own reason."""
    if not brief:
        return opening
    head, _, rest = opening.partition(". ")
    return f"{head}. {brief} {rest}".strip()


def for_call(database, tools, call_id, now: datetime | None = None) -> str | None:
    """The spoken brief if this is the first call of his day, else None."""
    from .voice_runtime import agenda

    now = now or datetime.now(UTC)
    with database.connect() as db:
        pref = db.execute("SELECT timezone FROM app.call_preferences LIMIT 1").fetchone()
        zone = (pref or {}).get("timezone") or "Europe/Berlin"
        if not first_call_today(db, call_id, zone, now):
            return None
    return spoken(agenda(tools, zone, now))
