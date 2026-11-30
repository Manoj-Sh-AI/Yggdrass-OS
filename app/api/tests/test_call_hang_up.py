"""After he hangs up (Manoj, 2026-11-30): words no turn answered are acted on when clear,
else he is rung back to clarify (2 minutes later, once more 5 minutes after a miss, then
the question waits on the call record). Removal is never done unheard. Invented data."""

from datetime import timedelta
from uuid import uuid4

from test_call_service import calls  # noqa: F401 -- the fixture
from test_task_calls import make_task, schedules

from yggdress_app.call_briefs import (
    CLARIFY,
    Answerer,
    Brief,
    after_hang_up,
    brief_key,
    clarify_level,
    unheard,
)


class Recorder:
    def __init__(self):
        self.done = []

    def __call__(self, name, values):
        self.done.append((name, values))
        return {"ok": name}


class Model:
    """Returns one fixed tool call, as the hang-up classifier would."""

    def __init__(self, name, values=None):
        self.block = {"type": "tool_use", "id": "t1", "name": name, "input": values or {}}

    def complete(self, **_):
        return type("Out", (), {"content": [self.block]})()


def start_schedule(client, service, clock):
    make_task(client, clock)
    service.tick()
    return next(s for s in schedules(service) if s["kind"] == "event_start")


def a_call(service):
    call_id = uuid4()
    with service.database.connect() as db:
        db.execute(
            "INSERT INTO app.calls(id,direction,state,room) VALUES (%s,'outbound','ended',%s)",
            (call_id, f"room-{call_id}"),
        )
    return call_id


def clarifies(service):
    with service.database.connect() as db:
        return db.execute(
            "SELECT * FROM app.call_schedules WHERE source_key LIKE 'clarify:%%' ORDER BY due_at"
        ).fetchall()


def summary(service, call_id):
    with service.database.connect() as db:
        return db.execute("SELECT summary FROM app.calls WHERE id=%s", (call_id,)).fetchone()[
            "summary"
        ]


def test_only_words_no_turn_answered_are_left():
    assert unheard(["Yes", "and move it to three"], ["yes"]) == "and move it to three"
    assert unheard(["Yes start it"], ["yes start it"]) == ""
    assert clarify_level("clarify:2:auto:task:x:1") == 2 and clarify_level("auto:x") == 0
    assert brief_key("clarify:1:auto:task:x:1") == "auto:task:x:1"


def test_a_clear_yes_on_a_start_call_starts_it(calls):  # noqa: F811
    client, service, clock = calls
    schedule = start_schedule(client, service, clock)
    act = Recorder()
    after_hang_up(service.database, None, schedule, "Yes", actions=act, title="Swim")
    assert act.done == [("confirm_start", {})]


def test_a_clear_answer_from_the_model_is_acted_on(calls):  # noqa: F811
    client, service, clock = calls
    schedule = start_schedule(client, service, clock)
    act = Recorder()
    after_hang_up(service.database, None, schedule, "push it to quarter past three",
                  actions=act, title="Swim", model=Model("move_item", {"start": "15:15"}))  # fmt: skip
    assert act.done == [("move", {"start": "15:15"})]
    assert clarifies(service) == []


def test_unclear_words_ring_back_in_two_minutes_with_his_words(calls):  # noqa: F811
    client, service, clock = calls
    schedule = start_schedule(client, service, clock)
    call_id = a_call(service)
    act = Recorder()
    after_hang_up(service.database, call_id, schedule, "maybe the other one",
                  actions=act, title="Swim", now=lambda: clock[0])  # fmt: skip
    assert act.done == []
    ring = clarifies(service)
    assert len(ring) == 1 and ring[0]["due_at"] == clock[0] + timedelta(minutes=2)
    assert ring[0]["source_key"].startswith("clarify:1:auto:task:")
    assert ring[0]["reason"].startswith(CLARIFY) and "maybe the other one" in ring[0]["reason"]
    assert "Rings back to ask" in summary(service, call_id)
    with service.database.connect() as db:
        assert service.reason(db, ring[0]).endswith("· a quick question")


def test_the_model_can_choose_to_ask_again(calls):  # noqa: F811
    client, service, clock = calls
    schedule = start_schedule(client, service, clock)
    after_hang_up(service.database, None, schedule, "the usual", actions=Recorder(),
                  title="Swim", model=Model("ask_again", {"question": "Which pool, sir?"}))  # fmt: skip
    assert clarifies(service)[0]["reason"] == CLARIFY + "Which pool, sir?"


def test_removal_is_never_done_unheard(calls):  # noqa: F811
    client, service, clock = calls
    schedule = start_schedule(client, service, clock)
    act = Recorder()
    after_hang_up(service.database, None, schedule, "yes", actions=act, title="Swim",
                  asking="remove")  # fmt: skip
    assert act.done == []
    assert "Shall I remove Swim?" in clarifies(service)[0]["reason"]


def test_a_missed_ring_back_tries_once_more_then_waits_as_an_open_question(calls):  # noqa: F811
    from yggdress_app.call_outcomes import after_missed

    client, service, clock = calls
    schedule = start_schedule(client, service, clock)
    after_hang_up(service.database, None, schedule, "hmm", actions=Recorder(), title="Swim",
                  now=lambda: clock[0])  # fmt: skip
    first = clarifies(service)[0]
    missed = a_call(service)
    with service.database.connect() as db:
        db.execute("UPDATE app.call_schedules SET call_id=%s,state='rung' WHERE id=%s",
                   (missed, first["id"]))  # fmt: skip
        assert after_missed(db, {"id": missed}, clock[0]) == "clarify 2"
    second = next(s for s in clarifies(service) if s["source_key"].startswith("clarify:2:"))
    assert second["due_at"] == clock[0] + timedelta(minutes=5)
    missed_again = a_call(service)
    with service.database.connect() as db:
        db.execute("UPDATE app.call_schedules SET call_id=%s,state='rung' WHERE id=%s",
                   (missed_again, second["id"]))  # fmt: skip
        assert after_missed(db, {"id": missed_again}, clock[0]) == "open question"
    assert summary(service, missed_again).startswith("Open question: ")


def test_a_ring_back_opens_with_its_question(calls):  # noqa: F811
    client, service, clock = calls
    schedule = start_schedule(client, service, clock)
    after_hang_up(service.database, None, schedule, "hmm", actions=Recorder(), title="Swim")
    ring = clarifies(service)[0]
    brief = Brief(brief_key(ring["source_key"]), "Swim", ring["due_at"], "ready",
                  summary="Swim starts soon.")  # fmt: skip
    answerer = Answerer(service.database, None, ring, brief, None, lookup=None,
                        actions=Recorder())  # fmt: skip
    assert answerer.opening().startswith("Sorry to ring back, sir. Just before you hung up")


def test_the_worker_hook_notes_words_on_a_call_he_started(calls):  # noqa: F811
    from types import SimpleNamespace

    from yggdress_app.voice_worker import hang_up_words

    _, service, _ = calls
    call_id = a_call(service)
    hang_up_words(service.database, call_id, SimpleNamespace(answerer=None), "buy milk", [])
    assert summary(service, call_id) == "Heard as you hung up: buy milk"


def test_the_worker_hook_hands_a_reminder_to_after_hang_up(calls):  # noqa: F811
    from types import SimpleNamespace

    from yggdress_app.voice_worker import hang_up_words

    client, service, clock = calls
    schedule = start_schedule(client, service, clock)
    act = Recorder()
    brief = Brief(schedule["source_key"], "Swim", schedule["due_at"], "ready", summary="Swim.")
    focus = Answerer(service.database, None, schedule, brief, None, lookup=None, actions=act)
    hang_up_words(service.database, None, SimpleNamespace(answerer=focus), "yes", [])
    assert act.done == [("confirm_start", {})]
