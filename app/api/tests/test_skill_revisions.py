"""A `skill.improve` card: nothing changes until Manoj approves it; approval adds a revision
that the registry then uses, with its lesson as the skill's EXPERIENCE. No model is called."""

from uuid import uuid4

import pytest
from psycopg.types.json import Jsonb
from test_yggdras_api import env  # noqa: F401 - the shared Yggdras fixture

from yggdress_app.agent_tools import Proposal, allowed
from yggdress_app.database import Database
from yggdress_app.skill_registry import SkillRegistry, experience, revisions, sha

SKILL = "plan-week"
LESSON = "Ask which week Manoj means before planning it."


def test_the_registry_uses_the_newest_revision_from_the_reviewed_body_only():
    skills = SkillRegistry()
    reviewed = skills.reviewed(SKILL, [])
    chain = [{"body": "Old fix.", "lesson": "First.", "source": sha(reviewed)},
             {"body": "New fix.", "lesson": "Second.", "source": sha(reviewed)},
             {"body": "Stale.", "lesson": "Gone.", "source": sha("an earlier file")}]  # fmt: skip
    view = skills.with_revisions({SKILL: chain})
    assert view.load(SKILL)["instructions"] == experience("New fix.", ["First.", "Second."])
    assert skills.load(SKILL)["instructions"] == reviewed  # the shared registry is unchanged
    row = {"name": "invented-walk", "area": "01-health", "description": "x", "cadence":
           "on-demand", "schedule": None, "input": None, "body": "Walk."}  # fmt: skip
    mine = skills.with_revisions({"invented-walk": [{"body": "Walk slowly.", "lesson": "Slow.",
                                                     "source": sha("Walk.")}]})  # fmt: skip
    assert mine.chosen("invented-walk", [row])["instructions"] == experience(
        "Walk slowly.", ["Slow."]
    )


def change(body, lesson=LESSON):
    return {"operation": "skill.improve", "explanation": f"Improve {SKILL}: {lesson}",
            "data": {"skill": SKILL, "body": body, "lesson": lesson,
                     "source_sha": sha(SkillRegistry().reviewed(SKILL, [])),
                     "evidence": {"runs": ["r1", "r2", "r3"], "diff": "+Ask first."}}}  # fmt: skip


@pytest.mark.parametrize("lesson", ["", "two\nlines", "x" * 201])
def test_a_card_needs_a_one_line_lesson(lesson):
    with pytest.raises(ValueError):
        Proposal.model_validate(change("Body.", lesson))


def test_a_specialist_can_never_propose_a_skill_change():
    with pytest.raises(ValueError):
        allowed("calendar", Proposal.model_validate(change("Body.")))


def card(database, body):
    with database.connect() as db:
        run = db.execute("INSERT INTO app.agent_runs(skill_cycle,agent_id,model_id,state) VALUES "
                         "(%s,'yggdras','m','completed') RETURNING id", (uuid4(),)).fetchone()["id"]  # fmt: skip
        return db.execute("INSERT INTO app.agent_proposals(run_id,ordinal,agent_id,payload) VALUES"
                          " (%s,0,'yggdras',%s) RETURNING id,version",
                          (run, Jsonb(change(body)))).fetchone()  # fmt: skip


def decide(client, row, decision):
    return client.post("/v1/application/agents/reviews/resolve", json={
        "key": str(uuid4()), "id": str(row["id"]), "version": row["version"],
        "decision": decision})  # fmt: skip


@pytest.fixture
def no_revisions(env, postgres):  # noqa: F811
    admin = Database(postgres["admin"])  # the app role may not delete a revision
    with admin.connect() as db:
        db.execute("DELETE FROM app.skill_revisions")
    yield env
    with admin.connect() as db:
        db.execute("DELETE FROM app.skill_revisions")


def test_approval_writes_a_revision_the_registry_and_catalog_then_use(no_revisions):
    client, state, *_, database = no_revisions
    better = state.skills.reviewed(SKILL, []) + "\nAsk which week Manoj means first."
    dismissed = card(database, "A change Manoj waved away.")
    assert decide(client, dismissed, "dismiss").json()["state"] == "dismissed"
    with database.connect() as db:
        assert revisions(db) == {}
    waiting = str(card(database, better)["id"])
    shown = next(r for r in client.get("/v1/application/agents/reviews").json()["reviews"]
                 if r["id"] == waiting)  # fmt: skip
    assert shown["payload"]["data"]["lesson"] == LESSON and shown["conversation_id"] is None
    out = decide(client, shown, "accept")
    assert out.status_code == 200 and out.json() == {"state": "accepted", "skill": SKILL,
                                                     "lesson": LESSON}  # fmt: skip
    detail = client.get(f"/v1/yggdras/skills/{SKILL}").json()
    assert detail["instructions"] == better and detail["experience"] == [LESSON]
    with database.connect() as db:
        view = state.skills.with_revisions(revisions(db))
        evidence = db.execute("SELECT evidence FROM app.skill_revisions").fetchone()["evidence"]
    assert view.load(SKILL)["instructions"] == experience(better, [LESSON])
    assert evidence["runs"] == ["r1", "r2", "r3"] and evidence["proposal"]
    assert client.get("/v1/yggdras/skills/send-email").json()["experience"] == []
