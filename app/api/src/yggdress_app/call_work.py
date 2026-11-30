"""What a reminder call does to Manoj's work, directly (Manoj, 2026-11-29).

- "Start it" on an event starts a timer: the event's work is a task linked to the event
  (event_task_links), created once, and started (an execution session), so time is counted
  and Today/Tasks show it in progress. Another running task is paused first.
- "Done" / "I didn't do it" records the outcome; a running timer stops (done) or pauses.
- "Move it to 15:00" moves the event.
- Everything decided or told on a call goes into the day's journal note (folder Journal),
  through the Brain's own writes, so it shows in Notes and on the graph.
- Journals are linked by free code (never a model): about the item's note(s) and its
  folder's hub, day to day (`precedes`), and mentions of notes named in a line. The last
  five journal lines on a topic are read back for calls and chat (2026-11-29).
"""

from __future__ import annotations

import json
import re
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


def skip_task(db, task_id) -> None:
    """Remove a reminded task by voice: it is skipped (kept in history), like a routine day."""
    from .planning import history, update

    row = db.execute("SELECT * FROM app.tasks WHERE id=%s FOR UPDATE", (task_id,)).fetchone()
    if row is None or row["done"] or row["state"] == "skipped":
        return
    if row["state"] == "in_progress":
        finish(db, row, did_it=False)  # its timer pauses first
    update(db, "tasks", row["id"], {"state": "skipped"})
    history(db, row["id"], "task.skip", {"by": "voice"})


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
    """A journal note (A20: structural type `journal`, dated slug, one-line description)."""
    title = f"Journal · {day.strftime('%d %b %Y')}"
    slug = journal_slug(day)
    return "\n".join(
        [
            "---",
            f"id: {json.dumps(slug)}",
            f"slug: {slug}",
            f"name: {json.dumps(title)}",
            "type: journal",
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


JOURNAL_SLUG = re.compile(r"^journal-\d{4}-\d{2}-\d{2}$")
LIFE_AREA = re.compile(r"^0[1-8]-([a-z-]+)$")
MIN_NAME = 4  # shorter titles match too much ordinary speech
RECENT = 5  # Manoj, 2026-11-29: only the latest few; older ones cost tokens and accuracy
SCAN = 30  # newest journals read at most, so the cost stays flat as the days add up
SOURCE_TAG = re.compile(r"\s*\(src: call, [0-9-]+\)\.?$")
WIKILINK = re.compile(r"\s*\[\[[^\]]+\]\]")


def hub_for(area: str | None) -> str | None:
    """The folder's hub note: `03-work-career` -> `hub-work-career`. User folders have none."""
    match = LIFE_AREA.match(area or "")
    return f"hub-{match.group(1)}" if match else None


def item_area(db, item) -> str | None:
    """The folder of the call's item: an event's own, else its task's (expand-contract safe)."""
    if not item:
        return None
    if item.get("kind") == "event":
        row = db.execute(
            "SELECT to_jsonb(e)->>'area' AS area FROM app.calendar_events e WHERE id=%s",
            (item["id"],),
        ).fetchone()
        return (row or {}).get("area")
    if item.get("task_id"):
        row = db.execute("SELECT area FROM app.tasks WHERE id=%s", (item["task_id"],)).fetchone()
        return (row or {}).get("area")
    return None


def _catalogue(notes) -> list[dict]:
    data = notes.http.call("GET", "search?q=")
    return data if isinstance(data, list) else (data or {}).get("notes", [])


def with_mentions(line: str, catalogue: list[dict], skip: set[str]) -> str:
    """Add [[slug]] after each existing note's title named in the line (A20 mentions):
    whole words, case-insensitive, once per note; hubs and journals are not mentioned."""
    out = line
    for note in sorted(catalogue, key=lambda n: -len(n.get("title") or "")):
        title, slug = (note.get("title") or "").strip(), note.get("slug") or ""
        if (len(title) < MIN_NAME or slug in skip or note.get("type") in ("hub", "journal")
                or f"[[{slug}]]" in out):  # fmt: skip
            continue
        pattern = re.compile(rf"(?<![\w\[])({re.escape(title)})(?![\w\]])", re.IGNORECASE)
        out = pattern.sub(lambda m, s=slug: f"{m.group(1)} [[{s}]]", out, count=1)
    return out


def _link(notes, source: str, target: str, verb: str, existing: set) -> None:
    if source == target or (verb, target) in existing:
        return
    try:
        notes.http.call("POST", f"note/{source}/link",
                        {"target_slug": target, "verb": verb, "preview": False})  # fmt: skip
        existing.add((verb, target))
    except Exception:  # noqa: BLE001, S110 -- e.g. a target note that is gone: skip that link
        pass


def journal(notes, day: date, line: str, about=(), area: str | None = None) -> bool:
    """Append one line to the day's journal note (made the first time) and link it. False
    if the Brain could not be reached: the call goes on; the line stays on the call record."""
    if notes is None or not line.strip():
        return False
    slug = journal_slug(day)
    try:
        try:
            current, made = notes.http.call("GET", f"note/{slug}"), False
        except Exception:  # noqa: BLE001 -- not there yet: make today's journal
            notes.create("call-journal", journal_text(day), slug)
            current, made = {}, True
        try:
            catalogue = _catalogue(notes)
        except Exception:  # noqa: BLE001 -- no mentions this time; the line still lands
            catalogue = []
        text = with_mentions(" ".join(line.split()).rstrip(".")[:600], catalogue, {slug})
        notes.http.call("POST", f"note/{slug}/add-fact",
                        {"line": f"{text}. (src: call, {day.isoformat()})"})  # fmt: skip
        existing = {(o.get("verb"), o.get("to")) for o in (current or {}).get("outgoing", [])}
        known = {n.get("slug") for n in catalogue}
        for target in [*about, hub_for(area)]:
            if target and (not known or target in known):
                _link(notes, slug, target, "about", existing)
        if made:
            chain(notes, catalogue, slug, JOURNAL_SLUG)
        return True
    except Exception:  # noqa: BLE001 -- the Brain is down: never break the call for it
        return False


def chain(notes, catalogue: list[dict], slug: str, pattern: re.Pattern) -> None:
    """Link the newest earlier dated note of the same kind `precedes` this one."""
    earlier = sorted(n["slug"] for n in catalogue
                     if pattern.match(n.get("slug") or "") and n["slug"] < slug)  # fmt: skip
    if earlier:
        _link(notes, earlier[-1], slug, "precedes", outgoing(notes, earlier[-1]))


def outgoing(notes, slug: str) -> set:
    """The (verb, target) links a note already has, so a rerun adds none twice."""
    try:
        current = notes.http.call("GET", f"note/{slug}") or {}
    except Exception:  # noqa: BLE001 -- unknown: the Brain's own checks still apply
        return set()
    return {(o.get("verb"), o.get("to")) for o in current.get("outgoing", [])}


def link_about(notes, catalogue: list[dict], slug: str, targets, existing=None) -> list[str]:
    """`about` links from a dated note to each target that exists. Returns those linked."""
    known = {n.get("slug") for n in catalogue}
    existing = set() if existing is None else existing
    done = []
    for target in dict.fromkeys(t for t in targets if t):
        if target != slug and (not known or target in known):
            _link(notes, slug, target, "about", existing)
            if ("about", target) in existing:
                done.append(target)
    return done


def day_targets(db, start, end) -> list[str]:
    """The notes a day's work touched (Manoj, 2026-11-30): notes linked to the tasks and
    events that had an outcome or were completed in [start, end), and their folders' hubs."""
    tasks = db.execute(
        "SELECT t.id, t.area FROM app.tasks t WHERE (t.completed_at >= %s AND t.completed_at < %s) "
        "OR t.id IN (SELECT item_id FROM app.item_outcomes WHERE item_kind='task' "
        "AND at >= %s AND at < %s) "
        "OR t.id IN (SELECT l.task_id FROM app.event_task_links l JOIN app.item_outcomes o "
        "ON o.item_kind='event' AND o.item_id=l.event_id WHERE o.at >= %s AND o.at < %s) LIMIT 40",
        (start, end, start, end, start, end),
    ).fetchall()
    events = db.execute(
        "SELECT e.id, to_jsonb(e)->>'area' AS area FROM app.calendar_events e "
        "WHERE e.id IN (SELECT item_id FROM app.item_outcomes WHERE item_kind='event' "
        "AND at >= %s AND at < %s) LIMIT 40",
        (start, end),
    ).fetchall()
    out: list[str] = []
    for table, column, rows in (("task_note_links", "task_id", tasks),
                                ("event_note_links", "event_id", events)):  # fmt: skip
        for row in rows:
            for ref in db.execute(
                f"SELECT n.external_id FROM app.{table} l JOIN app.note_refs n "
                f"ON n.id=l.note_ref_id WHERE l.{column}=%s AND n.source='brain' LIMIT 10",
                (row["id"],),
            ).fetchall():
                out.append(ref["external_id"])
    out += [hub_for(row["area"]) for row in [*tasks, *events]]
    return list(dict.fromkeys(t for t in out if t))


def _lines(body: str) -> list[str]:
    """The fact lines of a note body, oldest first."""
    out, facts = [], False
    for raw in (body or "").splitlines():
        if raw.startswith("## "):
            facts = raw.strip() == "## Facts"
        elif facts and raw.startswith("- "):
            out.append(raw[2:].strip())
    return out


def recent_lines(notes, slugs=(), words=(), before: date | None = None, limit: int = RECENT):
    """The latest *limit* journal lines about these notes (or naming one of *words*), newest
    first, as "YYYY-MM-DD: line". Only these few: older journals add tokens, latency and
    risk to accuracy (Manoj, 2026-11-29). Read-only; [] when the Brain is unreachable."""
    if notes is None:
        return []
    try:
        journals: set[str] = set()
        for slug in slugs:
            note = notes.http.call("GET", f"note/{slug}")
            journals |= {i.get("from_") for i in note.get("incoming", [])
                         if JOURNAL_SLUG.match(i.get("from_") or "")}  # fmt: skip
            journals |= {s for s in note.get("mentioned_in", []) if JOURNAL_SLUG.match(s)}
        wanted = [w.lower() for w in words if w and len(w) >= MIN_NAME]
        if wanted:
            journals |= {n["slug"] for n in _catalogue(notes)
                         if JOURNAL_SLUG.match(n.get("slug") or "")}  # fmt: skip
        out: list[str] = []
        for journal_ in sorted(journals, reverse=True)[:SCAN]:
            day = journal_.removeprefix("journal-")
            if before and day >= before.isoformat():
                continue
            body = notes.http.call("GET", f"note/{journal_}").get("body", "")
            for line in reversed(_lines(body)):
                if any(f"[[{s}]]" in line for s in slugs) or any(w in line.lower() for w in wanted):
                    out.append(
                        f"{day}: {WIKILINK.sub('', SOURCE_TAG.sub('', line)).strip().rstrip('.')}"
                    )
                    if len(out) >= limit:
                        return out
        return out
    except Exception:  # noqa: BLE001 -- context is optional; the call or chat goes on
        return []


def _zone(item):
    from zoneinfo import ZoneInfo

    return ZoneInfo((item or {}).get("timezone") or "Europe/Berlin")
