"""The skill-improvement cycle, free part: flagging rules, the threshold of 3, the weekly key
and the $0.50 hard stop. Invented runs only; no model is called."""

import threading
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from psycopg.types.json import Jsonb
from test_yggdras_api import env  # noqa: F401 - the shared Yggdras fixture

from yggdress_app import skill_flags
from yggdress_app.routine_jobs import RoutineScheduler
from yggdress_app.skill_flags import Budget, flag, run_cycle, survey


def fake(id_, *, skills=("plan-week",), stopped=False, error="", cost=0.01, steps=1):
    return {"id": id_, "steps": [{"skills": list(skills)}] * steps, "cost_usd": cost,
            "checker_stopped": stopped, "error": error}  # fmt: skip


def test_each_rule_flags_a_run_for_every_skill_it_used():
    runs = [fake("ok1"), fake("ok2"), fake("ok3"), fake("stop", stopped=True),
            fake("boom", error="It broke."), fake("fixed"), fake("dear", cost=0.05),
            fake("long", steps=4), fake("both", skills=("plan-week", "send-email"), stopped=True)]  # fmt: skip
    out = flag(runs, rejected={"fixed"})
    assert {f["run"]: f["reasons"] for f in out["plan-week"]} == {
        "stop": ["checker"], "boom": ["error"], "fixed": ["rejected"], "dear": ["cost"],
        "long": ["steps"], "both": ["checker"]}  # fmt: skip
    assert out["send-email"] == [{"run": "both", "reasons": ["checker"]}]


def test_an_ordinary_run_and_a_free_skill_are_never_outliers():
    assert flag([fake("a", cost=0), fake("b", cost=0), fake("c", cost=0)], set()) == {}
    assert flag([fake("a", skills=())], set()) == {}


def test_a_budget_refuses_a_call_that_could_cross_the_cap_and_stays_stopped():
    seen = []
    budget = Budget(0.50, 0.45, on_charge=seen.append)
    assert budget.allows(0.04)
    assert not budget.allows(0.06) and budget.stopped
    assert not budget.allows(0.0)  # a hard stop: nothing more this cycle
    fresh = Budget(0.50)
    fresh.charge([{"cost": 0.3}, {"cost": 0.2}])
    assert fresh.stopped and seen == [] and fresh.spent == 0.5


def add_run(db, skill="plan-week", *, stopped=True, age=timedelta(hours=1)):
    rid = uuid4()
    db.execute("INSERT INTO app.yggdras_runs(id,source,request,route,steps,cost_usd,"
               "checker_stopped,created_at) VALUES (%s,'chat','invented','single',%s,0.01,%s,"
               "now()-%s)", (rid, Jsonb([{"skills": [skill]}]), stopped, age))  # fmt: skip
    return rid


def proposal(db, skill, state="pending"):
    run = db.execute("INSERT INTO app.agent_runs(skill_cycle,agent_id,model_id,state) VALUES "
                     "(%s,'yggdras','m','completed') RETURNING id", (uuid4(),)).fetchone()["id"]  # fmt: skip
    db.execute("INSERT INTO app.agent_proposals(run_id,ordinal,agent_id,payload,state,resolved_at)"
               " VALUES (%s,0,'yggdras',%s,%s,CASE WHEN %s<>'pending' THEN now() END)",
               (run, Jsonb({"operation": "skill.improve", "data": {"skill": skill}}), state,
                state))  # fmt: skip


def test_three_flagged_runs_make_a_candidate_and_two_or_old_ones_do_not(env):  # noqa: F811
    *_, database = env
    with database.connect() as db:
        for _ in range(3):
            add_run(db, "plan-week")
        for _ in range(2):
            add_run(db, "send-email")
        add_run(db, "send-email", age=timedelta(days=8))  # outside the 7-day window
        add_run(db, "send-email", stopped=False)
        found = survey(db, datetime.now(UTC))
    assert found["candidates"] == ["plan-week"]
    assert len(found["flagged"]["send-email"]) == 2


def test_an_open_proposal_blocks_and_a_decided_one_resets_the_count(env):  # noqa: F811
    *_, database = env
    with database.connect() as db:
        for _ in range(3):
            add_run(db, "plan-week")
            add_run(db, "send-email")
        proposal(db, "plan-week")  # still waiting for Manoj
        proposal(db, "send-email", "dismissed")  # its evidence was used up
        found = survey(db, datetime.now(UTC))
    assert found["candidates"] == [] and found["open"] == ["plan-week"]
    assert "send-email" not in found["flagged"]


def test_a_cycle_runs_once_per_key_and_logs_cost_never_request_text(env):  # noqa: F811
    _c, state, *_, database = env
    with database.connect() as db:
        for _ in range(3):
            add_run(db, "plan-week")
    calls = []

    def improve(state_, skill, flagged, budget, cycle):
        calls.append((skill, len(flagged)))
        budget.charge([{"cost": 0.12}])
        return {"skill": skill, "card": True}

    now = datetime(2026, 12, 7, 9, tzinfo=UTC)
    first = run_cycle(state, now=now, key="skill-improve:test", improve=improve)
    assert first["ran"] and first["spent_usd"] == 0.12 and calls == [("plan-week", 3)]
    assert run_cycle(state, now=now, key="skill-improve:test", improve=improve)["ran"] is False
    with database.connect() as db:
        job = db.execute("SELECT status,outcome,payload FROM app.scheduled_jobs "
                         "WHERE kind='skill-improve'").fetchone()  # fmt: skip
    assert job["status"] == "done" and job["payload"]["spent_usd"] == 0.12
    assert "1 card(s)" in job["outcome"] and "invented" not in str(job)


def test_the_week_spend_is_a_hard_stop_across_cycles(env):  # noqa: F811
    _c, state, *_, database = env
    with database.connect() as db:
        for _ in range(3):
            add_run(db, "plan-week")
    now = datetime(2026, 12, 9, 9, tzinfo=UTC)

    def spend_all(state_, skill, flagged, budget, cycle):
        budget.charge([{"cost": 0.5}])
        return {"skill": skill, "card": False}

    assert run_cycle(state, now=now, improve=spend_all)["budget_reached"]
    called = []
    later = run_cycle(state, now=now + timedelta(days=1),
                      improve=lambda *a: called.append(a) or {})  # fmt: skip
    assert later["ran"] and called == [] and later["budget_reached"]


def test_the_manual_trigger_needs_a_session_and_only_flags_without_a_model(env):  # noqa: F811
    client, _s, model, *_ = env
    anonymous = type(client)(client.app, base_url=str(client.base_url))
    assert anonymous.post("/v1/yggdras/skills/improve").status_code in (401, 403)
    out = client.post("/v1/yggdras/skills/improve").json()
    assert out["ran"] and out["spent_usd"] == 0
    assert model.seen == []  # flagging is free: no model call


def test_the_scheduler_starts_the_weekly_cycle_once_per_iso_week():
    now = [datetime(2026, 12, 7, 0, 1, tzinfo=UTC)]
    seen, done = [], threading.Event()
    scheduler = RoutineScheduler(None, None, now=lambda: now[0])
    scheduler.weekly = lambda at: (seen.append(at), done.set())
    scheduler.start_weekly()
    scheduler.start_weekly()
    assert done.wait(2) and len(seen) == 1
    now[0] += timedelta(days=7)
    done.clear()
    scheduler.start_weekly()
    assert done.wait(2) and len(seen) == 2
    assert skill_flags.week_of(now[0]) == "2026-W51"


@pytest.mark.parametrize("day,start", [(datetime(2026, 12, 9, 23, tzinfo=UTC), 7),
                                       (datetime(2026, 12, 7, 0, tzinfo=UTC), 7)])  # fmt: skip
def test_the_week_starts_on_monday_utc(day, start):
    assert skill_flags.week_start(day) == datetime(2026, 12, start, tzinfo=UTC)
