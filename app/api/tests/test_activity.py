"""The Activity page's data: invented runs and calls only, real test database, read-only route."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from psycopg.types.json import Jsonb

from yggdress_app.activity import short
from yggdress_app.database import Database

SECRET = "INVENTED_PRIVATE_REQUEST_TEXT"


@pytest.fixture
def db(setup, postgres):
    with Database(postgres["admin"]).connect() as conn:
        conn.execute("TRUNCATE app.yggdras_feedback, app.yggdras_runs, app.calls "
                     "RESTART IDENTITY CASCADE")  # fmt: skip
    return Database(postgres["admin"])


def pipeline(db, ago, *, source="chat", route="quick", cost=0.0, ms=1000, error="", skills=()):
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO app.yggdras_runs(id,source,request,route,steps,cost_usd,latency_ms,"
            "error,created_at) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (uuid4(), source, SECRET, route, Jsonb([{"agent": "yggdras", "skills": list(skills)}]),
             cost, ms, error, datetime.now(UTC) - ago),
        )  # fmt: skip


def chat_run(db, ago, *, state="completed", seconds=4, error="", tokens=(0, 0)):
    created = datetime.now(UTC) - ago
    with db.connect() as conn:
        convo = conn.execute("INSERT INTO app.chat_conversations DEFAULT VALUES RETURNING id"
                             ).fetchone()["id"]  # fmt: skip
        message = conn.execute("INSERT INTO app.chat_messages(conversation_id,role,content) "
                               "VALUES (%s,'user',%s) RETURNING id", (convo, SECRET)
                               ).fetchone()["id"]  # fmt: skip
        request = conn.execute("INSERT INTO app.chat_requests(conversation_id,user_message_id,"
                               "user_message_version,state) VALUES (%s,%s,1,'completed') "
                               "RETURNING id", (convo, message)).fetchone()["id"]  # fmt: skip
        run = conn.execute(
            "INSERT INTO app.agent_runs(chat_request_id,agent_id,model_id,state,error,"
            "created_at,finished_at) VALUES (%s,'yggdras','invented-model',%s,%s,%s,%s) "
            "RETURNING id",
            (request, state, error, created, created + timedelta(seconds=seconds)),
        ).fetchone()["id"]  # fmt: skip
        conn.execute("INSERT INTO app.agent_steps(run_id,agent_id,ordinal,state,input_tokens,"
                     "output_tokens,created_at) VALUES (%s,'yggdras',1,'completed',%s,%s,%s)",
                     (run, *tokens, created))  # fmt: skip


def call(db, ago, *, answered=False):
    created = datetime.now(UTC) - ago
    with db.connect() as conn:
        conn.execute("INSERT INTO app.calls(id,direction,reason,state,room,summary,created_at,"
                     "answered_at) VALUES (%s,'outbound',%s,%s,'room',%s,%s,%s)",
                     (uuid4(), SECRET, "answered" if answered else "missed", SECRET, created,
                      created if answered else None))  # fmt: skip


def midnight():
    return datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)


def read(client, **params):
    return client.get("/v1/activity", params={"day_start": midnight().isoformat(), **params})


def test_empty_activity_is_all_zeros(signed_in, db):
    client, _, _ = signed_in
    got = read(client)
    assert got.status_code == 200
    body = got.json()
    assert body["cost_usd"] == {"today": 0.0, "window": 0.0}
    assert body["tokens"] == {"today": 0, "window": 0}
    assert body["calls"] == {"today": 0, "answered_today": 0, "window": 0, "answered_window": 0}
    assert body["groups"] == [] and body["failures"] == [] and body["days"] == 7


def test_sums_groups_failures_and_calls_without_any_content(signed_in, db):
    client, _, _ = signed_in
    now_ish = datetime.now(UTC) - midnight()  # how long ago midnight was
    today = min(timedelta(minutes=1), now_ish / 2)
    pipeline(db, today, cost=0.25, ms=1000, skills=["calendar"])
    pipeline(db, today, cost=0.5, ms=3000, skills=["calendar", "tasks"],
             error=f"Model refused\n{SECRET}")  # fmt: skip
    pipeline(db, timedelta(days=3), cost=1.0, ms=2000, source="voice")
    pipeline(db, timedelta(days=20), cost=9.0)  # outside the window: never counted
    chat_run(db, today, seconds=4, tokens=(100, 20))
    chat_run(db, timedelta(days=2), state="failed", seconds=6, error="The agent stopped.",
             tokens=(50, 5))  # fmt: skip
    call(db, today, answered=True)
    call(db, timedelta(days=4))
    call(db, timedelta(days=30), answered=True)

    got = read(client)
    assert got.status_code == 200
    body = got.json()
    assert body["cost_usd"] == {"today": 0.75, "window": 1.75}
    assert body["tokens"] == {"today": 120, "window": 175}
    assert body["calls"] == {"today": 1, "answered_today": 1, "window": 2, "answered_window": 1}
    groups = {(g["kind"], g["name"]): g for g in body["groups"]}
    assert set(groups) == {("source", "chat"), ("source", "voice"), ("skill", "calendar"),
                           ("skill", "tasks"), ("agent", "yggdras · chat")}  # fmt: skip
    assert groups[("source", "chat")] | {"last_run": None} == {
        "kind": "source", "name": "chat", "runs": 2, "failures": 1, "median_ms": 2000,
        "last_run": None}  # fmt: skip
    assert groups[("skill", "calendar")]["runs"] == 2
    assert groups[("skill", "tasks")]["failures"] == 1
    agent = groups[("agent", "yggdras · chat")]
    assert agent["runs"] == 2 and agent["failures"] == 1 and agent["median_ms"] == 5000
    assert [(f["kind"], f["name"], f["error"]) for f in body["failures"]] == [
        ("source", "chat · quick", "Model refused"), ("agent", "yggdras", "The agent stopped.")]  # fmt: skip
    assert SECRET not in got.text  # no request, message, reason or summary leaves the route


def test_the_window_follows_days(signed_in, db):
    client, _, _ = signed_in
    pipeline(db, timedelta(days=3), cost=1.0)
    assert read(client, days=1).json()["cost_usd"]["window"] == 0.0
    assert read(client, days=7).json()["cost_usd"]["window"] == 1.0


def test_bad_parameters_are_refused(signed_in, db):
    client, _, _ = signed_in
    assert read(client, days=0).status_code == 422
    assert read(client, days=32).status_code == 422
    naive = client.get("/v1/activity", params={"day_start": "2026-01-01T00:00:00"})
    assert naive.status_code == 422
    stale = (midnight() - timedelta(days=5)).isoformat()
    assert client.get("/v1/activity", params={"day_start": stale}).status_code == 422
    assert client.get("/v1/activity").status_code == 200  # no clock given: UTC midnight


def test_needs_sign_in_and_the_phone_may_read_it(setup, db):
    client, _, password, settings = setup
    assert client.get("/v1/activity").status_code == 401
    login = client.post("/v1/mobile/auth/login", json={"password": password},
                        headers={"Origin": settings.origin, "X-Yggdress-Login": "1"})  # fmt: skip
    assert login.status_code == 200
    phone = client.get("/v1/activity",
                       headers={"Authorization": "Bearer " + login.json()["token"]})  # fmt: skip
    assert phone.status_code == 200


def test_short_error_keeps_one_short_line():
    assert short("") == "" and short("  \n ") == ""
    assert short("first\nsecond") == "first"
    long = short("x" * 200)
    assert len(long) == 80 and long.endswith("…")
