"""Narrow application tools. Models propose; only reviewed code mutates records."""

from datetime import date
from typing import Literal
from urllib.parse import urlencode
from uuid import UUID

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from psycopg import sql
from psycopg.types.json import Jsonb
from pydantic import Field, model_validator

from .planning import LOCK, command_result, history, refresh_reminders, update
from .planning_models import Command, ExecutionInput, Model, TaskInput, TimeInput
from .temporal import DateItemInput, TimeCommand, temporal_result


class NoteDraft(Model):
    slug: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,199}$")
    text: str = Field(min_length=20, max_length=100000)

    @model_validator(mode="after")
    def template(self):
        if not self.text.startswith("---\n") or f"slug: {self.slug}" not in self.text:
            raise ValueError("A note needs the note template's frontmatter with its slug.")
        return self


class SkillDraft(Model):
    """A user skill Yggdras drafted with skill-creator (Manoj, 2026-12-05). It becomes a row
    in app.user_skills only when he approves the card; it unlocks no tools."""

    name: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")
    area: str = Field(max_length=80)
    description: str = Field(min_length=1, max_length=300)
    cadence: Literal["on-demand", "scheduled"] = "on-demand"
    schedule: str | None = Field(default=None, max_length=60)
    input: str | None = Field(default=None, max_length=120)
    body: str = Field(min_length=1, max_length=20000)

    @model_validator(mode="after")
    def rules(self):
        from .skill_registry import SkillError, card, registry

        try:
            card(self.model_dump(), None, "user")  # the scanner's own rules
        except SkillError as exc:
            raise ValueError(str(exc)) from None
        if self.name in registry().cards:
            raise ValueError(f"'{self.name}' is a built-in skill; choose another name.")
        return self


class SkillImprovement(Model):
    """A small change to one skill's instructions from the weekly improvement cycle
    (rationale/decisions/20261205-skill-improvement-loop.md). It becomes a row in
    app.skill_revisions only when Manoj approves the card."""

    skill: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")
    body: str = Field(min_length=1, max_length=20000)
    lesson: str = Field(min_length=1, max_length=200, pattern=r"^[^\n]+$")
    source_sha: str = Field(pattern=r"^[0-9a-f]{64}$")  # the reviewed body it started from
    evidence: dict = Field(default_factory=dict)  # run ids, diff, comparison, cost


SKILL_TOOL = {
    "name": "propose_skill",
    "description": (
        "Only with the skill-creator skill, when Manoj asks to turn a routine into a skill: "
        "draft ONE skill of his own. It is shown to him as a card and saved only if he "
        "approves. It gives instructions only and unlocks no tools."
    ),
    "input_schema": SkillDraft.model_json_schema(),
}


class FactSwap(Model):
    old: str = Field(min_length=1, max_length=2000)
    new: str = Field(min_length=1, max_length=2000)


class NoteChange(Model):
    slug: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,199}$")
    add: list[str] = Field(default_factory=list, max_length=20)
    replace: list[FactSwap] = Field(default_factory=list, max_length=20)
    remove: list[str] = Field(default_factory=list, max_length=20)


class Proposal(Model):
    operation: Literal[
        "task.create",
        "task.update",
        "task.execute",
        "task.cancel",
        "event.create",
        "event.update",
        "event.remove",
        "date_item.create",
        "date_item.update",
        "date_item.remove",
        "availability.create",
        "availability.update",
        "availability.remove",
        "block.create",
        "block.update",
        "block.remove",
        "note.create",
        "skill.create",
        "skill.improve",
        "note.update",
        "note.remove",
    ]
    id: UUID | None = None
    version: int | None = Field(default=None, ge=1, strict=True)
    data: dict = Field(default_factory=dict)
    explanation: str = Field(min_length=1, max_length=2000)

    @model_validator(mode="after")
    def valid(self):
        if self.operation == "note.create":
            # A brain note Yggdras drafted (Manoj, 2026-11-29: "save this conversation to my
            # brain"); it is written only when he presses Push to second brain.
            NoteDraft.model_validate(self.data)
            if self.id is not None or self.version is not None:
                raise ValueError("Creation cannot identify an existing item.")
            return self
        if self.operation in ("note.update", "note.remove"):
            # Edit or delete a brain note (Manoj, 2026-12-05: chat said it was not possible).
            # Applied through the Brain's own fact API only after he approves the card.
            change = NoteChange.model_validate(self.data)
            if self.operation == "note.update" and not (
                change.add or change.replace or change.remove
            ):
                raise ValueError("A note edit needs at least one fact to add, replace or remove.")
            if self.operation == "note.remove" and (change.add or change.replace or change.remove):
                raise ValueError("Deleting a note has no fact edits.")
            if self.id is not None or self.version is not None:
                raise ValueError("A note is identified by its slug.")
            return self
        if self.operation in ("skill.create", "skill.improve"):
            (SkillDraft if self.operation == "skill.create" else SkillImprovement).model_validate(
                self.data
            )
            if self.id is not None or self.version is not None:
                raise ValueError("Creation cannot identify an existing item.")
            return self
        create = self.operation.endswith(".create")
        if create and (self.id is not None or self.version is not None):
            raise ValueError("Creation cannot identify an existing item.")
        if not create and (self.id is None or self.version is None):
            raise ValueError("An existing item requires its exact version.")
        if self.operation.endswith((".remove", ".cancel")):
            if self.data:
                raise ValueError("Removal has no extra fields.")
        elif self.operation == "task.execute":
            body = ExecutionInput.model_validate(self.data)
            if body.action not in ("complete", "progress", "reopen") or body.block_id:
                raise ValueError("Focus and timer actions require the explicit task controls.")
        else:
            kind = self.operation.partition(".")[0]
            if (
                create
                and (kind in ("event", "availability", "block") or self.data.get("deadline_at"))
                and not self.data.get("timezone")
            ):
                raise ValueError("An exact time requires an explicit named timezone.")
            schema = (
                TaskInput if kind == "task" else DateItemInput if kind == "date_item" else TimeInput
            )
            body = schema.model_validate(self.data)
            if kind == "block":
                # A task's time block: the task it belongs to, an exact interval, no title.
                if (
                    (create and not body.task_id)
                    or (not create and body.task_id)
                    or (body.end is None and body.duration_minutes is None)
                    or body.start.tzinfo is None
                    or (body.end is not None and body.end.tzinfo is None)
                ):
                    raise ValueError(
                        "A task block needs its task and an exact offset-aware interval."
                    )
            elif isinstance(body, TimeInput) and (
                not body.title
                or body.task_id
                or (body.end is None and body.duration_minutes is None)
                or body.start.tzinfo is None
                or (body.end is not None and body.end.tzinfo is None)
            ):
                raise ValueError("An appointment needs a title and explicit offset-aware interval.")
        return self


class ReadQuery(Model):
    query: str = Field(
        default="",
        max_length=200,
        description="Optional words from a title. Leave empty to list everything in the range; "
        "never put a person's name or a question here.",
    )
    start: date | None = None
    end: date | None = None
    limit: int = Field(default=20, ge=1, le=40, strict=True)
    free_minutes: int | None = Field(
        default=None,
        ge=5,
        le=600,
        description="Calendar only: also return free slots of at least this many minutes "
        "between start and end (computed from events, task blocks and routines; 08:00-22:00).",
    )

    @model_validator(mode="after")
    def interval(self):
        if (self.start is None) != (self.end is None):
            raise ValueError("Supply both dates or neither.")
        if self.start and not 0 <= (self.end - self.start).days <= 62:
            raise ValueError("Read at most 63 days.")
        return self


TABLES = {
    "task": "tasks",
    "event": "calendar_events",
    "date_item": "calendar_date_items",
    "availability": "availability_windows",
    "block": "execution_blocks",
}


class ApplicationTools:
    def __init__(self, database):
        self.database = database

    def read(self, agent, values):
        if agent == "journal":
            return self.recent_journal(str(values.get("topic") or ""))
        body = ReadQuery.model_validate(values)
        result = {}
        kinds = ["task"] if agent == "tasks" else ["event", "date_item", "availability", "block"]
        with self.database.connect() as db:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            for kind in kinds:
                if kind == "block":
                    result["block"] = self.blocks(db, body)
                    continue
                table = TABLES[kind]
                temporal = {
                    "task": "COALESCE(due_date,(deadline_at AT TIME ZONE timezone)::date)",
                    "event": "(starts_at AT TIME ZONE timezone)::date",
                    "date_item": "starts_on",
                    "availability": "(starts_at AT TIME ZONE timezone)::date",
                }[kind]
                if kind == "date_item":
                    interval = "starts_on<=%s::date AND ends_before>%s::date"
                    bounds = (body.end, body.start)
                elif kind in ("event", "availability"):
                    interval = "starts_at<((%s::date+1)::timestamp AT TIME ZONE timezone) AND ends_at>(%s::date::timestamp AT TIME ZONE timezone)"
                    bounds = (body.end, body.start)
                else:
                    interval = temporal + " BETWEEN %s::date AND %s::date"
                    bounds = (body.start, body.end)
                fields = "id,title,version," + (
                    "objective,description,area,due_date,deadline_at,timezone,priority,estimated_minutes,effort,tags,goal_id,project_id,parent_id,state,done"
                    if kind == "task"
                    else "description,starts_on,ends_before,kind,cancelled"
                    if kind == "date_item"
                    else "description,starts_at,ends_at,timezone,cancelled"
                )
                if kind == "task":
                    fields += ",ARRAY(SELECT depends_on FROM app.task_dependencies WHERE task_id=tasks.id ORDER BY depends_on) AS dependencies"
                rows = db.execute(
                    sql.SQL(
                        "SELECT "
                        + fields
                        + " FROM app.{} WHERE (%s='' OR title ILIKE %s ESCAPE '\\') "
                        "AND (%s::date IS NULL OR " + interval + ") ORDER BY id LIMIT %s"
                    ).format(sql.Identifier(table)),
                    (
                        body.query,
                        "%"
                        + body.query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
                        + "%",
                        body.start,
                        *bounds,
                        body.limit + 1,
                    ),
                ).fetchall()
                result[kind] = {
                    "items": jsonable_encoder(rows[: body.limit]),
                    "truncated": len(rows) > body.limit,
                }
        if agent != "tasks" and body.free_minutes and body.start:
            from .free_slots import free_slots

            with self.database.connect() as db:
                result["free_slots"] = free_slots(
                    db, body.start, (body.end - body.start).days + 1, body.free_minutes
                )
        return result

    def blocks(self, db, body):
        """Task time blocks (when a task is scheduled), so they can be moved like events."""
        rows = db.execute(
            "SELECT b.id,b.version,b.task_id,t.title,t.priority,b.starts_at,b.ends_at,b.timezone,"
            "b.cancelled FROM app.execution_blocks b JOIN app.tasks t ON t.id=b.task_id "
            "WHERE NOT b.cancelled AND NOT t.done AND (%s='' OR t.title ILIKE %s ESCAPE '\\') "
            "AND (%s::date IS NULL OR (b.starts_at<((%s::date+1)::timestamp AT TIME ZONE b.timezone) "
            "AND b.ends_at>(%s::date::timestamp AT TIME ZONE b.timezone))) ORDER BY b.starts_at LIMIT %s",
            (
                body.query,
                "%"
                + body.query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
                + "%",
                body.start,
                body.end,
                body.start,
                body.limit + 1,
            ),
        ).fetchall()
        return {"items": jsonable_encoder(rows[: body.limit]), "truncated": len(rows) > body.limit}

    notes = None  # set by the application: the Brain notes client

    def recent_journal(self, topic: str) -> list[str]:
        """The last five journal lines on a topic: about or mentioning the best-matching
        notes, or naming the topic itself (call_work.recent_lines). Read-only."""
        from . import call_work

        topic = " ".join(topic.split())[:200]
        if self.notes is None or len(topic) < call_work.MIN_NAME:
            return []
        try:
            found = self.notes.http.call("GET", "search?" + urlencode({"q": topic}))
        except Exception:  # noqa: BLE001 -- no context, no failure: chat answers without it
            return []
        found = found if isinstance(found, list) else (found or {}).get("notes", [])
        slugs = [n["slug"] for n in found
                 if n.get("type") not in ("hub", "journal")][:3]  # fmt: skip
        return call_work.recent_lines(self.notes, slugs, words=[topic])

    def inspect(self, proposal, db=None):
        """Read current values; approvals never authorize an unknown target version."""
        if proposal.id is None:
            return None
        if db is None:
            with self.database.connect() as connection:
                return self.inspect(proposal, connection)
        table = TABLES[proposal.operation.partition(".")[0]]
        row = db.execute(
            sql.SQL("SELECT * FROM app.{} WHERE id=%s FOR UPDATE").format(sql.Identifier(table)),
            (proposal.id,),
        ).fetchone()
        if not row or row["version"] != proposal.version:
            raise HTTPException(
                409, "This item changed. Review a fresh proposal before applying it."
            )
        if proposal.operation.startswith("task."):
            row["dependencies"] = [
                item["depends_on"]
                for item in db.execute(
                    "SELECT depends_on FROM app.task_dependencies WHERE task_id=%s ORDER BY depends_on",
                    (proposal.id,),
                ).fetchall()
            ]
        if proposal.operation in ("task.update", "task.cancel") and (
            row["done"] or row["state"] in ("in_progress", "paused", "skipped")
        ):
            raise HTTPException(409, "Started or finished work is preserved. Use the task editor.")
        if proposal.operation == "task.update":
            body = TaskInput.model_validate(self.edit_values(db, proposal, row))
            if body.objective != row["objective"] or body.goal_id != row["goal_id"]:
                raise HTTPException(
                    409,
                    "The original goal must stay unchanged. Create separate work for a different goal.",
                )
        return jsonable_encoder(row)

    def edit_values(self, db, proposal, current):
        kind = proposal.operation.partition(".")[0]
        if kind == "task":
            baseline = {key: current[key] for key in TaskInput.model_fields if key in current}
            baseline["dependencies"] = [
                row["depends_on"]
                for row in db.execute(
                    "SELECT depends_on FROM app.task_dependencies WHERE task_id=%s ORDER BY depends_on",
                    (proposal.id,),
                ).fetchall()
            ]
        elif kind == "date_item":
            baseline = {key: current[key] for key in DateItemInput.model_fields if key in current}
        elif kind == "block":
            baseline = {
                "start": current["starts_at"],
                "end": current["ends_at"],
                "timezone": current["timezone"],
            }
        else:
            baseline = {
                "title": current["title"],
                "description": current["description"],
                "start": current["starts_at"],
                "end": current["ends_at"],
                "timezone": current["timezone"],
            }
        return {**baseline, **proposal.data}

    def execute(self, proposal, key, db):
        if proposal.operation == "note.create":
            # Through the Brain's own checked write: the note checker, the graph and Lia's
            # maps update exactly as for a note made in Notes.
            if self.notes is None:
                raise HTTPException(503, "Notes are not connected, so the note was not saved.")
            out = self.notes.create("agent-proposals", proposal.data["text"], proposal.data["slug"])
            note = (out or {}).get("note") or {}
            return {"note": proposal.data["slug"], "title": note.get("title", "")}
        if proposal.operation == "skill.create":
            # Add-only (migration 051): a name already taken is refused, never replaced.
            skill = SkillDraft.model_validate(proposal.data)
            added = db.execute(
                "INSERT INTO app.user_skills(name,area,description,cadence,schedule,input,body) "
                "VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (name) DO NOTHING RETURNING name",
                (skill.name, skill.area, skill.description, skill.cadence, skill.schedule,
                 skill.input, skill.body),
            ).fetchone()  # fmt: skip
            if not added:
                raise HTTPException(409, f"You already have a skill named {skill.name!r}.")
            return {"skill": skill.name}
        if proposal.operation == "skill.improve":
            # Add-only (migration 052): the newest revision is the skill's body from now on.
            change = SkillImprovement.model_validate(proposal.data)
            db.execute(
                "INSERT INTO app.skill_revisions(skill,body,lesson,evidence) VALUES (%s,%s,%s,%s)",
                (change.skill, change.body, change.lesson,
                 Jsonb({**change.evidence, "source_sha": change.source_sha,
                        "proposal": str(key)})),
            )  # fmt: skip
            return {"skill": change.skill, "lesson": change.lesson}
        if proposal.operation in ("note.update", "note.remove"):
            if self.notes is None:
                raise HTTPException(503, "Notes are not connected, so the note was not changed.")
            return change_note(self.notes, proposal)
        db.execute("SELECT pg_advisory_xact_lock(%s)", (LOCK,))
        current = self.inspect(proposal, db)
        values = {"key": key, "id": proposal.id, "version": proposal.version, "data": proposal.data}
        if current and proposal.operation.endswith(".update"):
            values["data"] = self.edit_values(db, proposal, current)
        db.execute("SELECT set_config('yggdress.command_id',%s,true)", (str(key),))
        if proposal.operation == "task.cancel":
            changed = update(db, "tasks", proposal.id, {"state": "skipped"})
            db.execute(
                "UPDATE app.execution_blocks SET cancelled=true,version=version+1 WHERE task_id=%s AND NOT cancelled",
                (proposal.id,),
            )
            history(db, proposal.id, "agent.cancel", {"goal_preserved": True})
            refresh_reminders(db)
            return jsonable_encoder({"id": changed["id"], "version": changed["version"]})
        if proposal.operation.startswith(("date_item.", "availability.")):
            result = temporal_result(db, TimeCommand(operation=proposal.operation, **values))
        else:
            result = command_result(db, Command(op=proposal.operation, **values))
        refresh_reminders(db)
        return jsonable_encoder(result)


def edited_body(raw: str, change: "NoteChange") -> str:
    """The note's text with the fact lines changed: replaced and removed lines must exist
    exactly; new facts go at the end of the Facts section."""
    lines = raw.split("\n")
    for swap in change.replace:
        if swap.old not in lines:
            raise ValueError(f"The note no longer has the fact: {swap.old[:80]}")
        lines[lines.index(swap.old)] = swap.new
    for line in change.remove:
        if line not in lines:
            raise ValueError(f"The note no longer has the fact: {line[:80]}")
        lines.remove(line)
    if change.add:
        if "## Facts" not in lines:
            raise ValueError("The note has no Facts section to add to.")
        end = lines.index("## Facts") + 1
        while end < len(lines) and not lines[end].startswith("## "):
            end += 1
        while end > 0 and not lines[end - 1].strip():
            end -= 1
        for fact in change.add:
            text = " ".join(fact.split()).lstrip("- ")
            lines.insert(end, f"- {text}")
            end += 1
    return "\n".join(lines)


def change_note(notes, proposal):
    """Apply an approved note edit or delete through the Brain's checked fact API."""
    owner = "agent-proposals"
    change = NoteChange.model_validate(proposal.data)
    note = notes.get(owner, change.slug)
    if proposal.operation == "note.remove":
        return notes.delete(owner, change.slug, note["note"]["version"])
    body = edited_body(note["note"]["rawBody"], change)
    preview = notes.preview(owner, change.slug, note["note"]["fetchToken"], body)
    return notes.confirm(owner, preview["token"])


def allowed(agent, proposal):
    if (agent == "tasks") != proposal.operation.startswith("task.") or (
        proposal.operation.startswith("skill.")  # skills come from skill-creator or the cycle
    ):
        raise ValueError("The proposed operation is outside this specialist's domain.")
    return proposal
