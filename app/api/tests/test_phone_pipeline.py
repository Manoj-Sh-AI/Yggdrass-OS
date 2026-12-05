"""Phone chat on the orchestration pipeline: scripted models only, never a paid call."""

from fastapi.testclient import TestClient
from notes_fixture import SyntheticBrain
from test_agent_specialists import ScriptedModel, proposal, text, tool
from test_application_agents import CATALOG, Lia, Receivers
from test_chat import command, conversation
from test_orchestration import Bound, Scripted, say, use
from test_yggdras_api import FACT, FakeNotes

from yggdress_app import phone_pipeline
from yggdress_app.agent_models import NoModel
from yggdress_app.agent_tools import ApplicationTools, Proposal
from yggdress_app.agent_worker import AgentWorker, RecordedModel, RecordedRouted
from yggdress_app.application import create_app
from yggdress_app.database import Database
from yggdress_app.notes_proxy import NotesProxy
from yggdress_app.orchestration import ROUTER_MODEL
from yggdress_app.orchestrator_api import Yggdrass


def build(signed_in, model=None, wired=True, old_model=None):
    original, _, settings = signed_in
    tokens = {
        name: "synthetic-private-" + name + "x" * 40
        for name in ("chat", "note_signals", "workflow_dispatch", "workflow", "background")
    }
    database = Database(settings.database_url)
    model = model or Scripted({})
    yggdras = Yggdrass(database, FakeNotes(), model, ApplicationTools(database))
    app = create_app(settings, notes=NotesProxy(SyntheticBrain()), receiver_tokens=tokens,
                     chat_catalog=CATALOG, agents_enabled=True, yggdras=yggdras)  # fmt: skip
    client = TestClient(app, base_url=settings.origin)
    client.cookies.update(original.cookies)
    client.headers.update(original.headers)
    old = old_model or ScriptedModel()
    worker = AgentWorker(app.state.agent_store, Receivers(client, tokens),
                         app.state.notes_proxy, Lia(), lambda _m: old, "synthetic-model",
                         pipeline=phone_pipeline.engine(yggdras) if wired else None)  # fmt: skip
    return client, app, worker, model, yggdras


def send(client, deliver=True, content="Ada's studio moved."):
    thread = conversation(client)
    thread = command(client, "conversation.route", {"agent_id": "yggdras",
                     "model_id": "default"}, thread)["conversation"]  # fmt: skip
    return command(client, "message.send", {"content": content, "deliver": deliver}, thread)


def runs(app, source="mobile"):
    with app.state.database.connect() as db:
        return db.execute("SELECT count(*) AS n FROM app.yggdras_runs WHERE source=%s",
                          (source,)).fetchone()["n"]  # fmt: skip


def test_phone_chat_runs_the_pipeline_and_its_card_becomes_a_review(signed_in):
    client, app, worker, model, yggdras = build(signed_in)
    model.scripts = {"router": [use("route", {"kind": "quick"})],
                     "yggdras": [say("Good to know.")], "notice": [use("offer_facts", FACT)]}  # fmt: skip
    before = runs(app)
    sent = send(client)
    assert worker.tick()
    history = client.get("/v1/chat/conversations/" + sent["conversation"]["id"]).json()
    assert history["requests"][0]["state"] == "completed"
    assert history["messages"][-1]["content"].startswith("Good to know.")
    assert ("router", ROUTER_MODEL, ["route"]) in model.seen  # "default": the router chose
    [review] = client.get("/v1/application/agents/reviews").json()["reviews"]
    assert review["conversation_id"] == sent["conversation"]["id"]
    assert review["payload"]["operation"] == "note.update"
    assert review["payload"]["data"]["add"] == [FACT["facts"][0]["fact"]]
    assert yggdras.cards.waiting(sent["conversation"]["id"]) == []  # never a web card too
    assert runs(app) == before + 1  # the Activity page still sees the run


def test_the_request_carries_history_and_the_local_clock(signed_in):
    client, _app, worker, model, _ = build(signed_in)
    model.scripts = {"router": [use("route", {"kind": "quick"})], "yggdras": [say("Fine.")]}
    seen = []
    complete = Bound.complete

    def spy(self, system, messages, tools):
        seen.append(messages)
        return complete(self, system, messages, tools)

    Bound.complete = spy
    try:
        send(client, content="What day is it?")
        assert worker.tick()
    finally:
        Bound.complete = complete
    last = seen[-1][-1]["content"]
    assert last.startswith("What day is it?") and '"timezone"' in last and '"today"' in last


def test_a_held_request_never_reaches_the_pipeline(signed_in):
    client, app, worker, model, _ = build(signed_in)
    before = runs(app)
    send(client, deliver=False)
    assert not worker.tick()
    assert model.seen == [] and runs(app) == before


def test_cancel_during_the_pipeline_stops_it_and_publishes_no_review(signed_in):
    client, _app, worker, model, _ = build(signed_in)
    model.scripts = {"router": [use("route", {"kind": "quick"})], "yggdras": [say("x")],
                     "notice": [use("offer_facts", FACT)]}  # fmt: skip
    sent = send(client)
    complete = Bound.complete

    def cancel_after_router(self, system, messages, tools):
        reply = complete(self, system, messages, tools)
        if self.agent == "router":
            command(client, "request.cancel", {}, sent["request"])
        return reply

    Bound.complete = cancel_after_router
    try:
        worker.tick()
    finally:
        Bound.complete = complete
    assert [m[0] for m in model.seen] == ["router"]  # no model call after the cancel
    assert client.get("/v1/application/agents/reviews").json()["reviews"] == []


def test_without_a_pipeline_the_older_steps_still_answer(signed_in):
    old = ScriptedModel(text("The older path answered."))
    client, _app, worker, model, _ = build(signed_in, wired=False, old_model=old)
    sent = send(client)
    assert worker.tick()
    history = client.get("/v1/chat/conversations/" + sent["conversation"]["id"]).json()
    assert history["messages"][-1]["content"] == "The older path answered."
    assert model.seen == [] and len(old.calls) == 1


def test_no_model_key_means_no_pipeline():
    assert phone_pipeline.engine(None) is None

    class Unkeyed:
        model = NoModel()

    assert phone_pipeline.engine(Unkeyed()) is None


def test_cards_map_to_proposals_and_unreviewable_ones_are_named():
    cards = [
        {"tool": "propose_tasks_change", "input": proposal()},
        {"tool": "offer_brain_fact", "input": {"slug": "pottery-course", "fact": "New fact."}},
        {"tool": "propose_brain_change",
         "input": {"slug": "pottery-course", "old_line": "Old.", "new_line": "New."}},
        {"tool": "propose_brain_change", "input": {"slug": "pottery-course", "old_line": "Old."}},
        {"tool": "send_email", "input": {"to": "a@example.test", "subject": "s", "body": "b"}},
        {"tool": "propose_calendar_change", "input": {"request": "move it"}},  # helper form
    ]  # fmt: skip
    made, unshown = phone_pipeline.proposals(cards)
    assert [p.operation for p in made] == ["task.create", *["note.update"] * 3]
    assert made[1].data == {"slug": "pottery-course", "add": ["New fact."]}
    assert made[2].data["replace"] == [{"old": "Old.", "new": "New."}]
    assert made[3].data["remove"] == ["Old."]
    assert unshown == ["send_email", "propose_calendar_change"]
    line = phone_pipeline.unshown_line(unshown)
    assert "send_email" in line and "nothing was done" in line


def test_a_chosen_model_is_pinned_and_default_lets_steps_choose():
    pinned = RecordedModel(object(), None, None, lambda: False)
    assert not hasattr(pinned.for_agent("router"), "with_model")
    routed = RecordedRouted(Scripted({}), None, None, lambda: False).for_agent("router")
    chosen = routed.with_model(ROUTER_MODEL)
    assert isinstance(chosen, RecordedModel) and chosen.model.model == ROUTER_MODEL


def _spy_messages():
    seen, complete = [], Bound.complete

    def spy(self, system, messages, tools):
        seen.append(messages)
        return complete(self, system, messages, tools)

    Bound.complete = spy
    return seen, lambda: setattr(Bound, "complete", complete)


def test_the_calendar_is_read_from_the_app_not_reported_unconnected(signed_in):
    # 2026-12-05 on the phone: "the calendar tool returned a 'not connected yet' error".
    client, _app, worker, model, _ = build(signed_in)
    model.scripts = {
        "router": [use("route", {"kind": "single"})],
        "yggdras": [use("load_skill", {"name": "calendar-precision"}),
                    use("read_calendar", {"start": "2026-12-05", "end": "2026-12-05"}, "u2"),
                    say("Nothing is on today.")]}  # fmt: skip
    seen, restore = _spy_messages()
    try:
        sent = send(client, content="What is on my calendar today?")
        assert worker.tick()
    finally:
        restore()
    results = [b["content"] for m in seen for turn in m if isinstance(turn.get("content"), list)
               for b in turn["content"] if b.get("type") == "tool_result"]  # fmt: skip
    read = [r for r in results if '"event"' in r]
    assert read and not any("not connected" in r for r in results)
    history = client.get("/v1/chat/conversations/" + sent["conversation"]["id"]).json()
    assert history["messages"][-1]["content"].startswith("Nothing is on today.")


def test_a_bad_range_comes_back_as_an_error_the_model_can_fix(signed_in):
    _client, _app, _worker, _model, yggdras = build(signed_in)
    reads = yggdras.app_reads()
    assert "error" in reads["read_tasks"]({"start": "2026-12-05"})  # one date without the other
    assert "task" in reads["read_tasks"]({"start": "2026-12-01", "end": "2026-12-05"})


def test_a_task_request_card_becomes_the_specialists_exact_review(signed_in):
    # The pipeline's propose_task_change carries words; the phone's review needs the change.
    old = ScriptedModel(tool("read_current", {}), tool("propose_change", proposal()),
                        text("One task is ready for review."))  # fmt: skip
    client, _app, worker, model, _ = build(signed_in, old_model=old)
    model.scripts = {
        "router": [use("route", {"kind": "single"})],
        "yggdras": [use("load_skill", {"name": "task-management"}),
                    use("propose_task_change", {"request": "Add the invented task."}, "u2"),
                    say("It is waiting for your approval.")]}  # fmt: skip
    sent = send(client, content="Add the invented task.")
    assert worker.tick()
    [review] = client.get("/v1/application/agents/reviews").json()["reviews"]
    assert review["conversation_id"] == sent["conversation"]["id"]
    assert review["payload"]["operation"] == "task.create"
    asked = old.calls[0][1][0]["content"]
    assert asked.startswith("Add the invented task.") and '"today"' in asked  # with his clock
    history = client.get("/v1/chat/conversations/" + sent["conversation"]["id"]).json()
    assert "cannot be approved from the phone" not in history["messages"][-1]["content"]


def test_request_cards_without_a_resulting_change_are_named_not_dropped():
    asked = []

    def expand(domain, request):
        asked.append((domain, request))
        return [] if domain == "calendar" else [Proposal.model_validate(proposal())]

    cards = [{"tool": "propose_task_change", "input": {"request": "add milk"}},
             {"tool": "propose_calendar_change", "input": {"request": "move it"}}]  # fmt: skip
    made, unshown = phone_pipeline.proposals(cards, expand)
    assert [p.operation for p in made] == ["task.create"]
    assert unshown == ["propose_calendar_change"]
    assert asked == [("tasks", "add milk"), ("calendar", "move it")]


def test_the_calendar_read_also_lists_tasks_due_that_day(signed_in):
    # Manoj, 2026-12-05: "If I ask what's on my calendar it says nothing even if I have
    # tasks"; events and tasks are given with equal weight.
    from uuid import uuid4

    _client, app, _worker, _model, yggdras = build(signed_in)
    with app.state.database.connect() as db:
        yggdras.app_tools.execute(Proposal.model_validate(proposal()), uuid4(), db)
    day = proposal()["data"]["due_date"]
    found = yggdras.app_reads()["read_calendar"]({"start": day, "end": day})
    assert [t["title"] for t in found["task"]["items"]] == ["Invented work"]
    assert "event" in found  # the calendar's own kinds are still there
    other = yggdras.app_reads()["read_calendar"]({"start": "2030-02-01", "end": "2030-02-01"})
    assert other["task"]["items"] == []
