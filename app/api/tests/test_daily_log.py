"""Yggdras's daily log (Manoj, 2026-11-29): built by code from the day's records, shown as a
card, written into the Yggdras log folder only on Push to brain."""

from datetime import date

from fastapi.testclient import TestClient
from notes_fixture import SyntheticBrain
from test_planning import send, task

from yggdress_app.application import create_app
from yggdress_app.daily_log import facts, note
from yggdress_app.notes_proxy import NotesProxy


def client_with_brain(signed_in):
    original, _, settings = signed_in
    brain = SyntheticBrain()
    app = create_app(settings, notes=NotesProxy(brain))
    client = TestClient(app, base_url=settings.origin)
    client.cookies.update(original.cookies)
    client.headers.update(original.headers)
    return client, brain


def test_the_log_says_what_happened_and_is_written_only_on_push(signed_in):
    client, brain = client_with_brain(signed_in)
    created, _ = task(client, title="Invented swim plan")
    send(client, "task.execute", {"action": "complete"}, created["id"], created["version"])
    today = date.today().isoformat()
    preview = client.get("/v1/application/daily-log", params={"day": today, "timezone": "UTC"})
    assert preview.status_code == 200, preview.text
    log = preview.json()
    assert log["slug"] == f"yggdras-log-{today}"
    assert any("Invented swim plan" in line for line in log["facts"])
    assert 'area: "20-yggdras-log"' in log["text"] and "(src: yggdras-log, " in log["text"]
    assert log["slug"] not in brain.notes  # a preview writes nothing
    pushed = client.post("/v1/application/daily-log/push", json={"day": today, "timezone": "UTC"})
    assert pushed.status_code == 200, pushed.text
    assert log["slug"] in brain.notes
    assert log["pushed"] is False
    again = client.get("/v1/application/daily-log", params={"day": today, "timezone": "UTC"})
    assert again.json()["pushed"] is True  # the card stops sitting on Today
    twice = client.post("/v1/application/daily-log/push", json={"day": today, "timezone": "UTC"})
    assert twice.status_code == 200 and twice.json()["pushed"] is True
    assert (
        client.get(
            "/v1/application/daily-log", params={"day": today, "timezone": "Mars/Base"}
        ).status_code
        == 422
    )


def test_a_quiet_day_still_makes_a_valid_note():
    log = note(
        date(2026, 11, 29), facts({"calls": [], "outcomes": [], "done": [], "decisions": []})
    )
    assert log["facts"] == [] and "quiet day" in log["summary"]
    assert log["text"].startswith("---\n") and "slug: yggdras-log-2026-11-29" in log["text"]
