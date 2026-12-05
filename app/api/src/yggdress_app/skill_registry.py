"""Yggdras's skills: the know-how, one folder per skill with a SKILL.md.

The layout follows Lia's skill library (frontmatter `name` and `description`, body loaded on
demand by `load_skill`), plus `domains`: the tool domains the skill unlocks (tool_gate.py).

Phase 2 (rationale/decisions/20261205-agentic-os-skills.md) adds, and the scanner validates:
- `area`: the skill's domain on the Skills page: a Brain folder value (`01-health`,
  `20-...`) or one of the two system domains, `memory` and `productivity`;
- `cadence`: `on-demand` or `scheduled`, with `schedule` (e.g. `daily 07:00`) when scheduled;
- `input` (optional): what to ask Manoj for before the skill runs (e.g. `topic`).

At startup the registry reads ONLY each file's frontmatter, line by line up to the closing
`---`; the body is never read until a task loads the skill, and then exactly once per
registry (cached). Built-in skills are files on disk because they are reviewed code. User
skills are rows in `app.user_skills`, written only when Manoj approves a skill card; `merge`
joins the two and a file name always wins on a clash. A user skill unlocks no tools.
"""

from __future__ import annotations

import copy
import hashlib
import re
from dataclasses import dataclass, field
from pathlib import Path

FOLDER = Path(__file__).parent / "agent_skills"
FENCE = "---"
NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
AREA = re.compile(r"^(memory|productivity|[0-9]{2}-[a-z0-9-]+)$")
SYSTEM_AREAS = ("memory", "productivity")
CADENCES = ("on-demand", "scheduled")
# `daily 07:00`, `weekdays 18:30`, `mon 09:00`; `first-call` = on the first call of the day.
SCHEDULE = re.compile(
    r"^(daily|weekdays|mon|tue|wed|thu|fri|sat|sun) (([01][0-9]|2[0-3]):[0-5][0-9]|first-call)$"
)


class SkillError(ValueError):
    pass


@dataclass(frozen=True)
class SkillCard:
    """What Yggdras sees about a skill before loading it."""

    name: str
    description: str
    domains: tuple[str, ...]
    path: Path | None
    area: str = "productivity"
    cadence: str = "on-demand"
    schedule: str | None = None
    input: str | None = None
    source: str = "file"  # "file" (reviewed code) or "user" (an approved app.user_skills row)

    def view(self) -> dict:
        """The card as the Skills pages show it."""
        return {"name": self.name, "description": self.description,
                "domains": list(self.domains), "area": self.area, "cadence": self.cadence,
                "schedule": self.schedule, "input": self.input, "source": self.source}  # fmt: skip


def read_frontmatter(path: Path) -> dict:
    """The YAML between the two `---` fences, read line by line: the body is never read."""
    lines: list[str] = []
    with path.open("rb") as handle:
        first = handle.readline().decode("utf-8").strip()
        if first != FENCE:
            raise SkillError(f"{path.parent.name}: SKILL.md must start with frontmatter")
        for raw in handle:
            line = raw.decode("utf-8")
            if line.strip() == FENCE:
                break
            lines.append(line)
        else:
            raise SkillError(f"{path.parent.name}: frontmatter is not closed")
    return parse_fields(lines, path.parent.name)


def parse_fields(lines: list[str], where: str) -> dict:
    """`key: value` lines; a value in brackets is a list (`domains: [tasks, calendar]`)."""
    meta: dict = {}
    for line in lines:
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, sep, value = line.partition(":")
        if not sep or not key.strip().isidentifier():
            raise SkillError(f"{where}: frontmatter line is not 'key: value': {line.strip()!r}")
        value = value.strip()
        if value.startswith("[") and value.endswith("]"):
            meta[key.strip()] = [
                v.strip().strip("'\"") for v in value[1:-1].split(",") if v.strip()
            ]
        else:
            meta[key.strip()] = value.strip("'\"")
    return meta


def card(meta: dict, path: Path | None, source: str = "file") -> SkillCard:
    """One validated card from frontmatter (a file) or from a user-skill row."""
    name = str(meta.get("name") or "")
    if not NAME.match(name):
        raise SkillError(f"{name!r}: a skill name is lowercase letters, digits and dashes")
    description = str(meta.get("description") or "").strip()
    if not description or "\n" in description:
        raise SkillError(f"{name}: needs a one-line description")
    domains = meta.get("domains") or []
    if not isinstance(domains, list) or not all(isinstance(d, str) for d in domains):
        raise SkillError(f"{name}: domains must be a list of names")
    area = str(meta.get("area") or "")
    if not AREA.match(area):
        raise SkillError(f"{name}: area must be a folder (01-health, 20-...) or "
                         f"one of {', '.join(SYSTEM_AREAS)}")  # fmt: skip
    cadence = str(meta.get("cadence") or "")
    if cadence not in CADENCES:
        raise SkillError(f"{name}: cadence must be on-demand or scheduled")
    schedule = str(meta.get("schedule") or "") or None
    if (cadence == "scheduled") != (schedule is not None):
        raise SkillError(f"{name}: a scheduled skill needs a schedule; an on-demand one has none")
    if schedule and not SCHEDULE.match(schedule):
        raise SkillError(f"{name}: schedule is like 'daily 07:00' or 'daily first-call'")
    wanted = str(meta.get("input") or "").strip() or None
    if wanted and ("\n" in wanted or len(wanted) > 120):
        raise SkillError(f"{name}: input is one short line")
    return SkillCard(name, description, tuple(domains), path, area, cadence, schedule,
                     wanted, source)  # fmt: skip


def scan(folder: Path = FOLDER) -> dict[str, SkillCard]:
    cards = {}
    for path in sorted(folder.glob("*/SKILL.md")):
        meta = read_frontmatter(path)
        if meta.get("name") != path.parent.name:
            raise SkillError(f"{path.parent.name}: name must equal the folder name")
        cards[path.parent.name] = card(meta, path)
    return cards


def user_rows(db) -> list[dict]:
    """The enabled user skills Manoj approved (app.user_skills, migration 051)."""
    return db.execute(
        "SELECT name,area,description,cadence,schedule,input,body FROM app.user_skills "
        "WHERE enabled ORDER BY name"
    ).fetchall()


def merge(files: dict[str, SkillCard], rows: list[dict]) -> dict[str, SkillCard]:
    """Files and user rows together; a file name wins on a clash. A broken row is skipped
    (the database checks the same rules, so this is only ever an old or hand-made row)."""
    out = dict(files)
    for row in rows:
        if row["name"] in out:
            continue
        try:
            out[row["name"]] = card({**row, "domains": []}, None, "user")
        except SkillError:
            continue
    return out


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def revisions(db) -> dict[str, list[dict]]:
    """Approved skill improvements (app.skill_revisions, migration 052), oldest first."""
    out: dict[str, list[dict]] = {}
    for row in db.execute("SELECT skill,body,lesson,evidence->>'source_sha' AS source FROM "
                          "app.skill_revisions ORDER BY id").fetchall():  # fmt: skip
        out.setdefault(row["skill"], []).append(dict(row))
    return out


def experience(body: str, lessons: list[str]) -> str:
    """Instructions with the lessons Manoj approved, as the skill's EXPERIENCE."""
    if not lessons:
        return body
    return body + "\n\n## Experience\n" + "\n".join(f"- {line}" for line in lessons)


@dataclass
class SkillRegistry:
    folder: Path = FOLDER
    cards: dict[str, SkillCard] = field(init=False)
    loads: dict[str, int] = field(init=False, default_factory=dict)  # body reads, per skill
    _bodies: dict[str, str] = field(init=False, default_factory=dict)
    revised: dict[str, list[dict]] = field(init=False, default_factory=dict)

    def __post_init__(self):
        self.cards = scan(self.folder)

    def with_revisions(self, revised: dict[str, list[dict]]) -> SkillRegistry:
        """This registry with approved revisions applied (one run's or one probe's view)."""
        view = copy.copy(self)
        view.revised = revised
        return view

    def current(self, name: str, reviewed: str) -> tuple[str, list[str]]:
        """The newest revision's body and every lesson, from revisions made against this
        reviewed body. If a pull request changed the file since, they no longer apply."""
        chain = [r for r in self.revised.get(name, []) if r["source"] == sha(reviewed)]
        return (chain[-1]["body"] if chain else reviewed), [r["lesson"] for r in chain]

    def reviewed(self, name: str, rows: list[dict]) -> str | None:
        """The reviewed body (the file, or the approved user-skill row), never counted as a
        task loading it."""
        card = merge(self.cards, rows).get(name)
        if card is None:
            return None
        if card.path is None:
            return next(r["body"] for r in rows if r["name"] == name)
        return card.path.read_text(encoding="utf-8").split(FENCE, 2)[2].strip()

    def index(self, names=None) -> str:
        """The skill index Yggdras gets at startup: names and descriptions only."""
        rows = [
            f"{c.name} | {c.description}"
            for n, c in sorted(self.cards.items())
            if names is None or n in names
        ]
        return "<skill-index>\nname | use it for\n" + "\n".join(rows) + "\n</skill-index>"

    def body(self, name: str) -> str:
        """The skill's instructions, read from disk the first time only."""
        card = self.cards.get(name)
        if card is None or card.path is None:
            raise SkillError(f"no skill '{name}' (see the skill index)")
        if name not in self._bodies:
            text = card.path.read_text(encoding="utf-8")
            self._bodies[name] = text.split(FENCE, 2)[2].strip()
            self.loads[name] = self.loads.get(name, 0) + 1
        return experience(*self.current(name, self._bodies[name]))

    def domains(self, name: str) -> tuple[str, ...]:
        card = self.cards.get(name)
        if card is None:
            raise SkillError(f"no skill '{name}'")
        return card.domains

    def load(self, name: str) -> dict:
        """What a load_skill call returns: the instructions and the domains they unlock."""
        return {"name": name, "instructions": self.body(name), "unlocks": list(self.domains(name))}

    def chosen(self, name: str | None, rows: list[dict]) -> dict | None:
        """The skill Manoj picked for a message, loaded first. A file skill loads as usual; a
        user skill is its approved body and unlocks nothing. An unknown name is None."""
        if not name:
            return None
        if name in self.cards:
            return self.load(name)
        row = next((r for r in rows if r["name"] == name), None)
        if row is None or name not in merge({}, [row]):
            return None
        return {"name": name, "instructions": experience(*self.current(name, row["body"])),
                "unlocks": []}  # fmt: skip


_REGISTRY: SkillRegistry | None = None


def registry() -> SkillRegistry:
    """The process-wide registry, scanned once at first use (startup)."""
    global _REGISTRY
    if _REGISTRY is None:
        _REGISTRY = SkillRegistry()
    return _REGISTRY


LOAD_SKILL = {
    "name": "load_skill",
    "description": "Load a skill from the skill index when the task matches it. Loading a skill "
    "gives its instructions and unlocks the tools of its domains; no other tools exist.",
    "input_schema": {
        "type": "object",
        "properties": {"name": {"type": "string"}},
        "required": ["name"],
        "additionalProperties": False,
    },
}
