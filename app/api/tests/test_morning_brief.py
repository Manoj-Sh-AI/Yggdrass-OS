"""The first call of the day opens with today's plan (Manoj, 2026-12-05)."""

from datetime import UTC, datetime

from yggdress_app.morning_brief import first_call_today, spoken, with_brief

AGENDA = {
    "today": "2026-12-05",
    "events": [
        {"title": "Dentist", "starts": "Sat 05 Dec 09:00", "ends": "Sat 05 Dec 10:00"},
        {"title": "Swim", "starts": "Sat 05 Dec 18:00", "ends": "Sat 05 Dec 19:00"},
        {"title": "Tomorrow thing", "starts": "Sun 06 Dec 09:00", "ends": "Sun 06 Dec 10:00"},
    ],
    "open_tasks": [
        {"title": "Eat oats, broccoli and eggs", "due": "2026-12-05", "overdue": False},
        {"title": "Pay rent", "due": "2026-12-01", "overdue": True},
    ],
}


def test_the_brief_reads_todays_events_and_tasks_with_equal_weight_and_no_invented_numbers():
    said = spoken(AGENDA)
    assert said == (
        "Today you have 2 events: Dentist at 09:00 and Swim at 18:00. "
        "1 task due today: Eat oats, broccoli and eggs. Still open from earlier: Pay rent."
    )
    assert "Tomorrow" not in said


def test_an_empty_day_says_so():
    assert spoken({"today": "2026-12-05", "events": [], "open_tasks": []}) == (
        "No events today. No tasks due."
    )


def test_the_brief_goes_after_the_greeting_and_before_the_reason():
    out = with_brief("Good morning, sir. Your swim starts at 07:00.", "Today you have 1 event.")
    assert out == "Good morning, sir. Today you have 1 event. Your swim starts at 07:00."
    assert with_brief("Hello.", None) == "Hello."


def test_only_the_first_answered_call_of_the_local_day_gets_it():
    seen = []

    class Db:
        def __init__(self, rows):
            self.rows = rows

        def execute(self, sql, params):
            seen.append(params[1])
            return self

        def fetchone(self):
            return self.rows

    now = datetime(2026, 12, 5, 6, 0, tzinfo=UTC)  # 07:00 in Berlin
    assert first_call_today(Db(None), "c", "Europe/Berlin", now)
    assert not first_call_today(Db({"?": 1}), "c", "Europe/Berlin", now)
    assert seen[0].isoformat() == "2026-12-05T00:00:00+01:00"  # Berlin midnight
