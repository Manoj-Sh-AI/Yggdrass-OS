"""Task reminder calls (Manoj, 2026-11-30): a task with a deadline rings 5 minutes before its
work slot (deadline minus estimate), can be started or removed on the call, and has its
own Tasks switch. Invented records only; no speech, no external calls."""

from datetime import timedelta
from uuid import uuid4

from test_call_service import calls  # noqa: F401 -- the fixture
from test_planning import send

from yggdress_app.call_briefs import act, item_for


def make_task(client, clock, minutes_ahead=60, estimate=15, title="Invented swim plan"):
    deadline = clock[0] + timedelta(minutes=minutes_ahead)
    return send(client, "task.create", {
        "title": title, "objective": "Write three invented lines",
        "deadline_at": deadline.isoformat(), "estimated_minutes": estimate,
        "timezone": "Europe/Berlin",
    }), deadline  # fmt: skip


def schedules(service, source_type="task"):
    with service.database.connect() as db:
        return db.execute(
            "SELECT * FROM app.call_schedules WHERE source_type=%s ORDER BY due_at", (source_type,)
        ).fetchall()


def test_a_task_rings_five_minutes_before_its_work_slot(calls):  # noqa: F811
    client, service, clock = calls
    made, deadline = make_task(client, clock, minutes_ahead=60, estimate=15)
    service.tick()
    start = [s for s in schedules(service) if s["kind"] == "event_start"]
    assert len(start) == 1
    # Slot 15 min before the deadline; the call 5 min before that.
    assert start[0]["due_at"] == deadline - timedelta(minutes=20)
    assert str(start[0]["source_id"]) == made["id"]
    with service.database.connect() as db:
        item = item_for(db, start[0])
        assert item["kind"] == "task" and item["task_id"] is not None
        assert item["ends_at"] == deadline
        assert service.reason(db, start[0]).startswith("Invented swim plan · starts ")
    clock[0] = start[0]["due_at"]
    service.tick()
    with service.database.connect() as db:
        assert (
            db.execute("SELECT count(*) AS n FROM app.calls WHERE state='ringing'").fetchone()["n"]
            == 1
        )


def test_the_tasks_switch_turns_task_calls_off_and_old_phones_keep_it(calls):  # noqa: F811
    client, service, clock = calls
    pref = client.get("/v1/calls/preferences").json()
    assert pref["tasks"] is True
    body = {k: v for k, v in pref.items() if k != "singleton"}
    assert client.put("/v1/calls/preferences", json={**body, "tasks": False}).status_code == 200
    old_phone = {k: v for k, v in body.items() if k != "tasks"}
    old_phone["version"] += 1
    assert client.put("/v1/calls/preferences", json=old_phone).status_code == 200
    assert client.get("/v1/calls/preferences").json()["tasks"] is False  # kept
    make_task(client, clock)
    service.tick()
    assert schedules(service) == []


def test_started_or_done_tasks_do_not_ring(calls):  # noqa: F811
    client, service, clock = calls
    made, _ = make_task(client, clock)
    send(client, "task.execute", {"action": "start"}, made["id"], made["version"])
    service.tick()
    assert [s for s in schedules(service) if s["kind"] == "event_start"] == []


def test_start_and_remove_on_a_task_call(calls):  # noqa: F811
    client, service, clock = calls
    started, _ = make_task(client, clock, title="Invented start")
    removed, _ = make_task(client, clock, minutes_ahead=90, title="Invented remove")
    service.tick()
    by_id = {str(s["source_id"]): s for s in schedules(service) if s["kind"] == "event_start"}
    assert act(service.database, None, by_id[started["id"]], "confirm_start", {})["started"]
    assert act(service.database, None, by_id[removed["id"]], "remove", {})["removed"]
    with service.database.connect() as db:
        state = {str(r["id"]): r["state"] for r in db.execute("SELECT id,state FROM app.tasks")}
        outcome = db.execute(
            "SELECT outcome FROM app.item_outcomes WHERE item_kind='task' AND item_id=%s",
            (removed["id"],),
        ).fetchone()
    assert state[started["id"]] == "in_progress"
    assert state[removed["id"]] == "skipped"
    assert outcome["outcome"] == "removed"
    # A removed task is no longer an item: its reminder is dropped, nothing rings for it.
    with service.database.connect() as db:
        assert item_for(db, by_id[removed["id"]]) is None


def test_a_missed_task_call_is_retried(calls):  # noqa: F811
    from yggdress_app.call_outcomes import after_missed

    client, service, clock = calls
    make_task(client, clock)
    service.tick()
    start = next(s for s in schedules(service) if s["kind"] == "event_start")
    with service.database.connect() as db:
        call_id = uuid4()
        db.execute(
            "INSERT INTO app.calls(id,direction,state,room) VALUES (%s,'outbound','missed',%s)",
            (call_id, f"room-{call_id}"),
        )
        db.execute("UPDATE app.call_schedules SET call_id=%s WHERE id=%s", (call_id, start["id"]))
        assert after_missed(db, {"id": call_id}, clock[0]) == "retry 1"
