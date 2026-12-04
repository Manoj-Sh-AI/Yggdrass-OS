"""Task reminder calls (Manoj, 2026-11-30): a task with a deadline rings 5 minutes before its
work slot (deadline minus estimate), can be started or removed on the call, and has its
own Tasks switch. Invented records only; no speech, no external calls."""

from datetime import timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

from test_call_service import calls  # noqa: F401 -- the fixture
from test_planning import send

from yggdress_app.call_briefs import act, item_for

ZONE = ZoneInfo("Europe/Berlin")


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


def test_before_the_switch_column_settings_save_and_tasks_ring(calls):  # noqa: F811
    """Expand-contract: this release runs before migration 048 adds the Tasks column."""
    client, service, clock = calls
    pref = client.get("/v1/calls/preferences").json()
    assert pref["tasks"] is True
    body = {k: v for k, v in pref.items() if k != "singleton"}
    assert client.put("/v1/calls/preferences", json=body).status_code == 200
    without = {k: v for k, v in body.items() if k != "tasks"}  # an older phone
    without["version"] += 1
    assert client.put("/v1/calls/preferences", json=without).status_code == 200
    make_task(client, clock)
    service.tick()
    assert [s for s in schedules(service) if s["kind"] == "event_start"]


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


# ------------------------------------------------------------------ after-calls


def make_event(client, clock, start_in, minutes=30, title="Invented meeting"):
    start = clock[0] + timedelta(minutes=start_in)
    return send(client, "event.create", {
        "title": title, "start": start.isoformat(),
        "end": (start + timedelta(minutes=minutes)).isoformat(), "timezone": "Europe/Berlin",
    })  # fmt: skip


def ends(service):
    with service.database.connect() as db:
        return db.execute(
            "SELECT * FROM app.call_schedules WHERE kind='event_end' AND state='pending' "
            "ORDER BY due_at"
        ).fetchall()


def test_an_after_call_rings_five_minutes_after_the_end(calls):  # noqa: F811
    client, service, clock = calls
    made, deadline = make_task(client, clock, minutes_ahead=60)
    service.tick()
    after = [s for s in ends(service) if str(s["source_id"]) == made["id"]]
    assert len(after) == 1 and after[0]["due_at"] == deadline + timedelta(minutes=5)
    with service.database.connect() as db:
        assert service.reason(db, after[0]).startswith("Invented swim plan · ends ")


def test_a_next_item_within_30_minutes_takes_the_after_call(calls):  # noqa: F811
    client, service, clock = calls
    soon, _ = make_task(client, clock, minutes_ahead=60, title="Invented soon")
    make_event(client, clock, start_in=60 + 20, title="Invented next")  # 20 min after
    later, _ = make_task(client, clock, minutes_ahead=200, title="Invented alone")
    service.tick()
    task_ends = {str(s["source_id"]) for s in ends(service) if s["source_type"] == "task"}
    assert soon["id"] not in task_ends  # the next item's call asks about it instead
    assert later["id"] in task_ends  # nothing follows within 30 min: its own after-call


def previous_setup(client, service, clock):
    from yggdress_app.call_briefs import previous_item

    earlier, _ = make_task(client, clock, minutes_ahead=60, title="Invented earlier")
    make_event(client, clock, start_in=70, title="Invented next")
    service.tick()
    start = next(s for s in schedules(service, "event") if s["kind"] == "event_start")
    with service.database.connect() as db:
        item = item_for(db, start)
        previous = previous_item(db, item)
    return earlier, start, previous


def test_the_next_call_asks_how_the_previous_item_went_and_logs_it(calls):  # noqa: F811
    from functools import partial

    from yggdress_app.call_briefs import Answerer, Brief

    client, service, clock = calls
    earlier, start, previous = previous_setup(client, service, clock)
    assert previous["title"] == "Invented earlier"
    brief = Brief(start["source_key"], "Invented next", start["due_at"], "ready",
                  summary="Invented next starts soon.")  # fmt: skip
    answerer = Answerer(service.database, None, start, brief, None, lookup=None,
                        actions=partial(act, service.database, None, start),
                        previous=previous)  # fmt: skip
    assert "how did Invented earlier go" in answerer.opening()
    said = answerer.reply([{"role": "user", "content": "Done"}])
    assert said.startswith("Noted, sir. Invented next starts soon.")
    with service.database.connect() as db:
        row = db.execute(
            "SELECT outcome,decided_by FROM app.item_outcomes WHERE item_kind='task' "
            "AND item_id=%s",
            (earlier["id"],),
        ).fetchone()
    assert row["outcome"] == "completed" and row["decided_by"] == "voice"


def test_progress_in_his_own_words_is_logged_without_settling_it(calls):  # noqa: F811
    from functools import partial

    from yggdress_app.call_briefs import Answerer, Brief

    client, service, clock = calls
    earlier, start, previous = previous_setup(client, service, clock)
    brief = Brief(start["source_key"], "Invented next", start["due_at"], "ready",
                  summary="Invented next starts soon.")  # fmt: skip
    answerer = Answerer(service.database, None, start, brief, None, lookup=None,
                        actions=partial(act, service.database, None, start),
                        previous=previous)  # fmt: skip
    answerer.reply([{"role": "user", "content": "About half of it, the rest tomorrow"}])
    with service.database.connect() as db:
        outcomes = db.execute(
            "SELECT count(*) AS n FROM app.item_outcomes WHERE item_id=%s", (earlier["id"],)
        ).fetchone()["n"]
        still_open = db.execute("SELECT count(*) AS n FROM app.tasks WHERE id=%s AND NOT done",
                               (earlier["id"],)).fetchone()["n"]  # fmt: skip
    assert outcomes == 0 and still_open == 1  # logged as progress, still open


# ------------------------------------------------------------------ start time and delete


def test_a_start_time_rings_before_its_block_not_the_deadline(calls):  # noqa: F811
    """Manoj, 2026-12-02: a task's start time is its time block; it rings 5 min before."""
    client, service, clock = calls
    start = clock[0] + timedelta(minutes=40)
    made = send(client, "task.create", {
        "title": "Invented block task", "objective": "Write three invented lines",
        "estimated_minutes": 30, "timezone": "Europe/Berlin",
    })  # fmt: skip
    send(client, "block.create", {
        "task_id": made["id"], "start": start.astimezone(ZONE).replace(tzinfo=None).isoformat(),
        "end": (start + timedelta(minutes=30)).astimezone(ZONE).replace(tzinfo=None).isoformat(),
    })  # fmt: skip
    service.tick()
    ring = [s for s in schedules(service) if str(s["source_id"]) == made["id"]]
    kinds = {s["kind"]: s["due_at"] for s in ring}
    assert kinds["event_start"] == start - timedelta(minutes=5)
    assert kinds["event_end"] == start + timedelta(minutes=35)


def test_delete_removes_a_task_completely(calls):  # noqa: F811
    client, service, clock = calls
    made, _ = make_task(client, clock, title="Invented gone")
    send(client, "task.execute", {"action": "start"}, made["id"], made["version"])
    service.tick()
    with service.database.connect() as db:
        version = db.execute("SELECT version FROM app.tasks WHERE id=%s", (made["id"],)).fetchone()
    out = send(client, "task.delete", {}, made["id"], version["version"])
    assert out["deleted"] is True
    with service.database.connect() as db:
        for table in ("tasks", "execution_sessions", "task_history"):
            column = "id" if table == "tasks" else "task_id"
            assert (
                db.execute(
                    f"SELECT count(*) AS n FROM app.{table} WHERE {column}=%s", (made["id"],)
                ).fetchone()["n"]
                == 0
            )
        assert (
            db.execute(
                "SELECT count(*) AS n FROM app.call_schedules WHERE source_id=%s AND state='pending'",
                (made["id"],),
            ).fetchone()["n"]
            == 0
        )


def test_a_stale_delete_is_refused(calls):  # noqa: F811
    client, _, clock = calls
    made, _ = make_task(client, clock, title="Invented kept")
    send(client, "task.delete", {}, made["id"], made["version"] + 5, status=409)


def test_delete_removes_a_task_with_a_start_time(calls):  # noqa: F811
    """2026-12-04, on the phone: a task's reminders point at its time block, so deleting a
    task with a start time failed until the reminders went first (migration 050)."""
    client, service, clock = calls
    start = clock[0] + timedelta(minutes=40)
    made = send(client, "task.create", {
        "title": "Invented block gone", "objective": "Write three invented lines",
        "estimated_minutes": 30, "timezone": "Europe/Berlin",
    })  # fmt: skip
    send(client, "block.create", {
        "task_id": made["id"], "start": start.astimezone(ZONE).replace(tzinfo=None).isoformat(),
        "duration_minutes": 30, "timezone": "Europe/Berlin",
    })  # fmt: skip
    with service.database.connect() as db:
        assert (
            db.execute(
                "SELECT count(*) AS n FROM app.reminder_requests WHERE block_id IS NOT NULL "
                "AND task_id=%s",
                (made["id"],),
            ).fetchone()["n"]
            > 0
        )  # the case that failed: a reminder on the block
        version = db.execute("SELECT version FROM app.tasks WHERE id=%s", (made["id"],)).fetchone()
    assert send(client, "task.delete", {}, made["id"], version["version"])["deleted"] is True
    with service.database.connect() as db:
        for table in ("execution_blocks", "reminder_requests"):
            assert (
                db.execute(
                    f"SELECT count(*) AS n FROM app.{table} WHERE task_id=%s", (made["id"],)
                ).fetchone()["n"]
                == 0
            )
