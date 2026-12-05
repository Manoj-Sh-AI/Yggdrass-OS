"""The chat agent knows Manoj's clock (2026-12-05: it asked for a timezone it already had)."""

from datetime import UTC, datetime

from yggdress_app import agent_specialists, agent_tools
from yggdress_app.agent_worker import local_time


class Rows:
    def __init__(self, row):
        self.row = row

    def fetchone(self):
        return self.row


class Database:
    def __init__(self, row=None, fail=False):
        self.row, self.fail = row, fail

    def connect(self):
        database = self

        class Connection:
            def __enter__(self):
                if database.fail:
                    raise RuntimeError("no table")
                return self

            def __exit__(self, *exc):
                return False

            def execute(self, sql, params=None):
                return Rows(database.row)

        return Connection()


NOW = datetime(2026, 12, 4, 23, 45, tzinfo=UTC)  # already Saturday in Berlin


def test_local_time_uses_the_call_timezone_and_its_date():
    out = local_time(Database({"timezone": "Europe/Berlin"}), NOW)
    assert out == {
        "timezone": "Europe/Berlin",
        "local_now": "2026-12-05T00:45+01:00",
        "today": "2026-12-05",
        "weekday": "Saturday",
    }


def test_local_time_falls_back_to_berlin_when_preferences_are_missing():
    assert local_time(Database(None), NOW)["timezone"] == "Europe/Berlin"
    assert local_time(Database(fail=True), NOW)["today"] == "2026-12-05"
    assert local_time(Database({"timezone": "Asia/Kolkata"}), NOW)["today"] == "2026-12-05"


def test_the_read_tool_says_the_query_only_filters_titles():
    description = agent_tools.ReadQuery.model_json_schema()["properties"]["query"]["description"]
    assert "Leave empty to list everything" in description


def test_no_agent_prompt_tells_it_to_ask_for_the_timezone():
    import inspect

    from yggdress_app import agent_orchestrator, agent_worker

    for module in (agent_worker, agent_orchestrator, agent_specialists):
        assert "Do not infer; ask" not in inspect.getsource(module)
        assert "invent missing dates, timezone" not in inspect.getsource(module)
