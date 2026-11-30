"""Journals in the brain (Manoj, 2026-11-29): each call line is linked by free code, about
the item's note and its folder's hub, day to day, with mentions; and only the last five
journal lines on a topic are read back."""

from datetime import date

from yggdress_app import call_work


class Brain:
    """The Brain API as call_work uses it: notes, facts, typed links, mentions, search."""

    def __init__(self, notes):
        self.notes = {n["slug"]: {"type": "topic", "body": "", **n} for n in notes}
        self.links = []  # (from, verb, to)
        outer = self

        class Http:
            def call(self, method, path, body=None):
                if path.startswith("search"):
                    return [{"slug": s, "title": n.get("title", s), "type": n["type"]}
                            for s, n in sorted(outer.notes.items())]  # fmt: skip
                _, slug, *op = path.split("/")
                if slug not in outer.notes:
                    raise LookupError(slug)
                if method == "GET":
                    return outer.view(slug)
                if op == ["add-fact"]:
                    note = outer.notes[slug]
                    note["body"] = note["body"].replace("## Facts\n", f"## Facts\n- {body['line']}\n", 1) \
                        if "## Facts\n" in note["body"] else note["body"] + f"\n## Facts\n- {body['line']}\n"  # fmt: skip
                    return {"done": True}
                if op == ["link"]:
                    if body["target_slug"] not in outer.notes:
                        raise LookupError(body["target_slug"])
                    outer.links.append((slug, body["verb"], body["target_slug"]))
                    return {"done": True}
                raise AssertionError(path)

        self.http = Http()

    def create(self, owner, text, slug):
        self.notes[slug] = {"slug": slug, "title": slug, "type": "journal", "body": text}
        return {"note": {"slug": slug}}

    def view(self, slug):
        note = self.notes[slug]
        incoming = [{"verb": v, "from_": a} for a, v, b in self.links if b == slug]
        outgoing = [{"verb": v, "to": b} for a, v, b in self.links if a == slug]
        mentioned_in = [s for s, n in self.notes.items() if f"[[{slug}]]" in n["body"]]
        return {**note, "incoming": incoming, "outgoing": outgoing, "mentioned_in": mentioned_in}


def brain():
    return Brain([
        {"slug": "swimming", "title": "Swimming", "type": "topic"},
        {"slug": "german-course", "title": "German course", "type": "topic"},
        {"slug": "hub-health", "title": "Health", "type": "hub"},
        {"slug": "journal-2026-11-28", "title": "Journal", "type": "journal",
         "body": "## Facts\n"},
    ])  # fmt: skip


def test_a_call_line_is_linked_about_the_item_note_its_hub_and_the_day_before():
    b = brain()
    day = date(2026, 11, 29)
    ok = call_work.journal(b, day, "Swim session: done. Talked about the German course",
                           about=["swimming"], area="01-health")  # fmt: skip
    assert ok
    assert "type: journal" in b.notes["journal-2026-11-29"]["body"]  # A20
    assert ("journal-2026-11-29", "about", "swimming") in b.links
    assert ("journal-2026-11-29", "about", "hub-health") in b.links
    assert ("journal-2026-11-28", "precedes", "journal-2026-11-29") in b.links
    line = b.notes["journal-2026-11-29"]["body"]
    assert "German course [[german-course]]" in line  # a mention, by free code
    # A second line the same day adds no duplicate links and no second chain link.
    call_work.journal(b, day, "Swim session: moved", about=["swimming"], area="01-health")
    assert b.links.count(("journal-2026-11-29", "about", "swimming")) == 1
    assert sum(1 for x in b.links if x[1] == "precedes") == 1


def test_user_folders_and_cross_have_no_hub_and_missing_notes_are_skipped():
    assert call_work.hub_for("03-work-career") == "hub-work-career"
    assert call_work.hub_for("20-swimming") is None and call_work.hub_for("cross") is None
    b = brain()
    assert call_work.journal(b, date(2026, 11, 29), "x", about=["gone-note"], area="cross")
    assert not [x for x in b.links if x[1] == "about"]


def test_mentions_whole_words_once_and_never_hubs_or_short_titles():
    catalogue = [{"slug": "swimming", "title": "Swimming", "type": "topic"},
                 {"slug": "hub-health", "title": "Health", "type": "hub"},
                 {"slug": "gym", "title": "Gym", "type": "topic"}]  # fmt: skip
    out = call_work.with_mentions("swimming then swimmingly, health and gym", catalogue, set())
    assert out == "swimming [[swimming]] then swimmingly, health and gym"


def test_only_the_last_five_lines_on_the_topic_newest_first():
    b = brain()
    for n in range(1, 9):
        call_work.journal(b, date(2026, 11, n), f"Swimming lap {n}", about=["swimming"])
        call_work.journal(b, date(2026, 11, n), f"Unrelated {n}")
    lines = call_work.recent_lines(b, ["swimming"], words=["Swimming"])
    assert lines == [f"2026-11-0{n}: Swimming lap {n}" for n in (8, 7, 6, 5, 4)]
    assert call_work.recent_lines(None, ["swimming"]) == []


def test_chat_reads_the_last_journal_lines_on_a_topic():
    from yggdress_app.agent_tools import ApplicationTools as AgentTools

    b = brain()
    call_work.journal(b, date(2026, 11, 20), "Swimming went well", about=["swimming"])
    tools = AgentTools.__new__(AgentTools)
    tools.notes = b
    assert tools.read("journal", {"topic": "Swimming"}) == ["2026-11-20: Swimming went well"]
    assert tools.read("journal", {"topic": "ab"}) == []  # too short to mean anything


def test_the_call_briefing_carries_only_the_last_five_lines():
    from yggdress_app.call_briefs import Answerer, Brief

    lines = [f"2026-11-0{n}: line {n}" for n in range(9, 0, -1)]
    brief = Brief("k", "Swim", None, "ready", summary="s", context="c")
    answerer = Answerer(None, None, None, brief, model=None, lookup=None, actions=None,
                        history=lines)  # fmt: skip
    briefing = answerer.system()[1]["text"]
    assert '"recent_journal": ["2026-11-09: line 9"' in briefing
    assert "line 4" not in briefing and "line 5" in briefing


class Rows:
    def __init__(self, rows):
        self.rows = rows

    def fetchall(self):
        return self.rows


class DayDB:
    """The day's records as day_targets reads them: one completed task in Health, linked to
    the swimming note; one event outcome in a user folder (no hub)."""

    def execute(self, sql, params=()):
        if "FROM app.tasks" in sql:
            return Rows([{"id": "t1", "area": "05-health"}])
        if "FROM app.calendar_events" in sql:
            return Rows([{"id": "e1", "area": "20-mine"}])
        if "task_note_links" in sql:
            return Rows([{"external_id": "swimming"}])
        return Rows([])

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class Database:
    def connect(self):
        return DayDB()


def test_a_pushed_log_joins_the_mesh_and_chains_to_yesterdays():
    from yggdress_app.daily_log import weave

    b = brain()
    b.notes["journal-2026-11-30"] = {"slug": "journal-2026-11-30", "type": "journal", "body": ""}
    b.notes["yggdras-log-2026-11-29"] = {"slug": "yggdras-log-2026-11-29", "type": "concept",
                                         "body": ""}  # fmt: skip
    b.notes["yggdras-log-2026-11-30"] = {"slug": "yggdras-log-2026-11-30", "type": "concept",
                                         "body": ""}  # fmt: skip
    catalogue = call_work._catalogue(b)
    linked = weave(Database(), b, "yggdras-log-2026-11-30", date(2026, 11, 30), "UTC", catalogue)
    assert set(linked) == {"swimming", "hub-health", "journal-2026-11-30"}
    assert ("yggdras-log-2026-11-30", "about", "swimming") in b.links
    assert ("yggdras-log-2026-11-30", "about", "hub-health") in b.links
    assert ("yggdras-log-2026-11-30", "about", "journal-2026-11-30") in b.links
    assert ("yggdras-log-2026-11-29", "precedes", "yggdras-log-2026-11-30") in b.links
    # Run again (the backfill is safe to repeat): no duplicate links.
    weave(Database(), b, "yggdras-log-2026-11-30", date(2026, 11, 30), "UTC", catalogue)
    assert len(b.links) == len(set(b.links))
