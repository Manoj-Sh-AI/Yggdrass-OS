"""Call Back on the missed-call notification (Manoj, 2026-12-02): the call opens with the
newest missed reminder that still matters; others follow one at a time while he stays on
the call, and are dropped if he has hung up. Invented data only."""

from datetime import timedelta
from uuid import uuid4

from test_call_service import calls  # noqa: F401 -- the fixture
from test_task_calls import make_task, schedules

from yggdress_app.call_briefs import CALLBACK, Answerer, Brief, act, brief_key, missed_items


def miss(service, schedule):
    """Ring this reminder and let it go unanswered."""
    call_id = uuid4()
    with service.database.connect() as db:
        db.execute(
            "INSERT INTO app.calls(id,direction,state,room,created_at) "
            "VALUES (%s,'outbound','missed',%s,%s)",
            (call_id, f"room-{call_id}", service.now()),
        )
        db.execute(
            "UPDATE app.call_schedules SET state='rung',call_id=%s WHERE id=%s",
            (call_id, schedule["id"]),
        )


def two_missed(client, service, clock):
    make_task(client, clock, minutes_ahead=60, title="Invented first")
    make_task(client, clock, minutes_ahead=90, title="Invented second")
    service.tick()
    starts = [s for s in schedules(service) if s["kind"] == "event_start"]
    for s in starts:
        miss(service, s)
    return starts


def call_back(client):
    return client.post("/v1/calls", json={"key": str(uuid4()), "device": "phone", "callback": True})


def on_call(service, call_id):
    with service.database.connect() as db:
        return db.execute(
            "SELECT * FROM app.call_schedules WHERE reason=%s ORDER BY due_at", (CALLBACK,)
        ).fetchall()


def test_call_back_opens_with_the_newest_missed_item_and_queues_the_rest(calls):  # noqa: F811
    client, service, clock = calls
    two_missed(client, service, clock)
    started = call_back(client)
    assert started.status_code == 200, started.text
    rows = on_call(service, started.json()["id"])
    assert [r["state"] for r in rows] == ["rung", "pending"]
    assert str(rows[0]["call_id"]) == started.json()["id"] and rows[1]["call_id"] is None
    assert rows[1]["due_at"] - rows[0]["due_at"] == timedelta(seconds=90)
    assert all(r["source_key"].startswith("callback:") for r in rows)
    brief = Brief(brief_key(rows[0]["source_key"]), "Invented", rows[0]["due_at"], "ready",
                  summary="Invented starts soon.")  # fmt: skip
    answerer = Answerer(service.database, None, rows[0], brief, None, lookup=None,
                        actions=lambda *_: {})  # fmt: skip
    assert answerer.opening().startswith("Thanks for calling back, sir. Invented starts soon.")
    assert answerer.announcement().startswith("One more you missed, sir.")


def test_a_queued_item_joins_while_he_is_on_that_call(calls):  # noqa: F811
    client, service, clock = calls
    two_missed(client, service, clock)
    started = call_back(client).json()
    clock[0] += timedelta(seconds=91)
    service.tick()
    rows = on_call(service, started["id"])
    assert [r["state"] for r in rows] == ["rung", "rung"]
    assert {str(r["call_id"]) for r in rows} == {started["id"]}


def test_a_queued_item_is_dropped_once_he_hangs_up(calls):  # noqa: F811
    client, service, clock = calls
    two_missed(client, service, clock)
    started = call_back(client).json()
    with service.database.connect() as db:
        db.execute("UPDATE app.calls SET state='ended' WHERE id=%s", (started["id"],))
    clock[0] += timedelta(seconds=91)
    service.tick()
    assert [r["state"] for r in on_call(service, started["id"])] == ["rung", "cancelled"]
    with service.database.connect() as db:
        assert (
            db.execute("SELECT count(*) AS n FROM app.calls WHERE state='ringing'").fetchone()["n"]
            == 0
        )


def test_answered_or_gone_items_are_not_raised_again(calls):  # noqa: F811
    client, service, clock = calls
    starts = two_missed(client, service, clock)
    assert act(service.database, None, starts[0], "confirm_start", {})["started"]
    with service.database.connect() as db:
        left = missed_items(db, clock[0])
    assert [str(r["source_id"]) for r in left] == [str(starts[1]["source_id"])]


def test_a_plain_call_brings_nothing_in(calls):  # noqa: F811
    client, service, clock = calls
    two_missed(client, service, clock)
    plain = client.post("/v1/calls", json={"key": str(uuid4()), "device": "phone"})
    assert plain.status_code == 200, plain.text
    assert on_call(service, plain.json()["id"]) == []
