"""The skill-improvement cycle, paid part, with scripted models only (no paid call): the
diff-size cap, the budget's hard stop, a probe that never executes a card, a card whose
approval revises the skill, and no eval file ever read."""

import pathlib
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from test_orchestration import Scripted, say, use
from test_skill_flags import add_run
from test_skill_revisions import no_revisions  # noqa: F401 - Yggdras, no revisions
from test_yggdras_api import FACT, env  # noqa: F401 - the shared Yggdras fixture

from yggdress_app.skill_flags import Budget, run_cycle
from yggdress_app.skill_improve import BudgetReached, Metered, changed_lines, draft
from yggdress_app.skill_registry import experience, revisions

SKILL = "plan-week"
LESSON = "Ask which week Manoj means before planning it."


def edit(body):
    return use("propose_skill_edit", {"body": body, "lesson": LESSON})


def test_a_change_over_30_lines_is_refused_and_a_small_one_passes():
    body = "One.\nTwo.\nThree."
    small = Scripted({"editor": [edit(body + "\nAsk which week first.")]})
    assert draft(small, SKILL, body, [])["lesson"] == LESSON
    big = body + "".join(f"\nExtra line {i}." for i in range(31))
    assert changed_lines(body, big) == 31
    assert draft(Scripted({"editor": [edit(big)]}), SKILL, body, [])["refused"]
    assert draft(Scripted({"editor": [edit(body)]}), SKILL, body, [])["refused"]
    assert draft(Scripted({"editor": [say("no tool")]}), SKILL, body, [])["refused"]


def test_a_metered_call_that_could_cross_the_cap_is_never_made():
    model = Scripted({"editor": [say("x")]})
    budget = Budget(0.50, 0.495)
    with pytest.raises(BudgetReached):
        Metered(model, budget).for_agent("editor").complete("s", [], [])
    assert model.seen == [] and budget.stopped
    roomy = Budget(0.50)
    Metered(model, roomy).for_agent("editor").with_model("claude-haiku-5-5").complete("s", [], [])
    assert model.seen and 0 < roomy.spent < 0.001


@pytest.fixture
def flagged(no_revisions):  # noqa: F811
    client, state, model, brain, _p, database = no_revisions
    with database.connect() as db:
        ids = [add_run(db, SKILL) for _ in range(3)]
    return client, state, model, brain, database, ids


def test_a_cycle_drafts_probes_without_writes_and_approval_revises_the_skill(flagged, monkeypatch):
    client, state, model, brain, database, ids = flagged
    better = state.skills.reviewed(SKILL, []) + "\nAsk which week Manoj means first."
    model.scripts = {"editor": [edit(better)],
                     "router": [use("route", {"kind": "quick"})] * 6,
                     "yggdras": [say("Here is the plan.")] * 6,
                     "notice": [use("offer_facts", FACT)]}  # fmt: skip
    opened = []
    real_open = pathlib.Path.open
    monkeypatch.setattr(pathlib.Path, "open",
                        lambda self, *a, **k: opened.append(self) or real_open(self, *a, **k))  # fmt: skip
    out = run_cycle(state, now=datetime.now(UTC))
    assert out["candidates"] == [SKILL] and out["proposals"][0]["card"], out
    assert 0 < out["spent_usd"] < 0.5
    assert not any("evals" in p.parts for p in opened)  # the held-out eval is never read
    # The probe: a card was proposed in a replay, but nothing was shown, held or executed.
    assert not [c for c in brain.calls if c[0] == "POST"]
    assert state.cards.waiting("default") == []
    with database.connect() as db:
        assert db.execute("SELECT count(*) AS n FROM app.yggdras_runs").fetchone()["n"] == 3
        assert revisions(db) == {}  # nothing changes before Manoj approves
    reviews = client.get("/v1/application/agents/reviews").json()["reviews"]
    card = next(r for r in reviews if r["payload"]["operation"] == "skill.improve")
    data = card["payload"]["data"]
    assert data["skill"] == SKILL and data["lesson"] == LESSON
    assert sorted(data["evidence"]["runs"]) == sorted(str(i) for i in ids)
    assert "+Ask which week Manoj means first." in data["evidence"]["diff"]
    first = data["evidence"]["comparison"][0]
    assert first["old"]["stopped"] and not first["new"]["stopped"]  # the offered fact
    decided = client.post("/v1/application/agents/reviews/resolve", json={
        "key": str(uuid4()), "id": card["id"], "version": card["version"],
        "decision": "accept"})  # fmt: skip
    assert decided.status_code == 200 and decided.json()["lesson"] == LESSON
    with database.connect() as db:
        view = state.skills.with_revisions(revisions(db))
    assert view.load(SKILL)["instructions"] == experience(better, [LESSON])
    # The evidence is used up: the same runs never make a second proposal.
    assert run_cycle(state, now=datetime.now(UTC))["candidates"] == []


def test_a_spent_week_makes_no_model_call_and_no_card(flagged):
    _c, state, model, _b, database, _ids = flagged
    with database.connect() as db:
        db.execute("INSERT INTO app.scheduled_jobs(kind,payload,run_at,available_at,dedupe_key,"
                   "source_ref,status) VALUES ('skill-improve','{\"spent_usd\": 0.5}',now(),now(),"
                   "'skill-improve:spent','skills','done')")  # fmt: skip
    out = run_cycle(state, now=datetime.now(UTC))
    assert out["budget_reached"] and out["proposals"] == [] and model.seen == []
    with database.connect() as db:
        assert not db.execute("SELECT 1 FROM app.agent_proposals").fetchone()
