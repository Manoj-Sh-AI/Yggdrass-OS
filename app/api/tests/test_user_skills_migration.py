"""Migration 051: user skills are add-only for the application role, checked by the database."""

import psycopg
import pytest

from yggdress_app.database import Database

ROW = (
    "INSERT INTO app.user_skills(name,area,description,cadence,schedule,input,body) "
    "VALUES (%s,%s,%s,%s,%s,%s,%s)"
)


@pytest.fixture
def skills(postgres):
    Database(postgres["admin"]).migrate()
    with Database(postgres["admin"]).connect() as db:
        db.execute("DELETE FROM app.user_skills")
    return postgres


def test_the_application_role_adds_and_reads_a_skill(skills):
    with Database(skills["runtime"]).connect() as db:
        db.execute(ROW, ("invented-walk", "01-health", "An invented walk.", "on-demand",
                         None, "route", "Walk the invented route."))  # fmt: skip
        db.execute(ROW, ("invented-brief", "productivity", "An invented brief.", "scheduled",
                         "daily 07:00", None, "Read the invented day."))  # fmt: skip
        rows = db.execute("SELECT name,enabled,version FROM app.user_skills ORDER BY name")
        assert [(r["name"], r["enabled"], r["version"]) for r in rows] == [
            ("invented-brief", True, 1),
            ("invented-walk", True, 1),
        ]


@pytest.mark.parametrize("query", ["UPDATE app.user_skills SET enabled=false",
                                   "DELETE FROM app.user_skills"])  # fmt: skip
def test_the_application_role_cannot_change_or_remove_a_skill(skills, query):
    with pytest.raises(psycopg.errors.InsufficientPrivilege), \
            Database(skills["runtime"]).connect() as db:  # fmt: skip
        db.execute(query)


@pytest.mark.parametrize(
    "values",
    [
        ("Bad Name", "01-health", "x", "on-demand", None, None, "b"),  # name is a slug
        ("ok", "health", "x", "on-demand", None, None, "b"),  # area is a folder or system domain
        ("ok", "memory", "two\nlines", "on-demand", None, None, "b"),  # one-line description
        ("ok", "memory", "x", "weekly", None, None, "b"),  # unknown cadence
        ("ok", "memory", "x", "scheduled", None, None, "b"),  # scheduled needs a schedule
        ("ok", "memory", "x", "on-demand", "daily 07:00", None, "b"),  # on-demand has none
        ("ok", "memory", "x", "on-demand", None, None, ""),  # a body
    ],
)
def test_the_database_refuses_a_malformed_skill(skills, values):
    with pytest.raises(psycopg.errors.CheckViolation), \
            Database(skills["runtime"]).connect() as db:  # fmt: skip
        db.execute(ROW, values)


def test_a_chat_message_may_name_a_skill(skills):
    with Database(skills["admin"]).connect() as db:
        column = db.execute(
            "SELECT is_nullable FROM information_schema.columns "
            "WHERE table_schema='app' AND table_name='chat_messages' AND column_name='skill'"
        ).fetchone()
    assert column["is_nullable"] == "YES"
