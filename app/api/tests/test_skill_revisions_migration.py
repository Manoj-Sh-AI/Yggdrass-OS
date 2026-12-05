"""Migration 052: skill revisions are add-only for the application role, checked by the database;
the improvement cycle may own an agent run."""

import uuid

import psycopg
import pytest
from psycopg.types.json import Jsonb

from yggdress_app.database import Database

ROW = "INSERT INTO app.skill_revisions(skill,body,lesson,evidence) VALUES (%s,%s,%s,%s)"


@pytest.fixture
def revisions(postgres):
    Database(postgres["admin"]).migrate()
    with Database(postgres["admin"]).connect() as db:
        db.execute("DELETE FROM app.skill_revisions")
        db.execute("DELETE FROM app.agent_runs WHERE skill_cycle IS NOT NULL")
    return postgres


def test_the_application_role_adds_and_reads_a_revision(revisions):
    with Database(revisions["runtime"]).connect() as db:
        db.execute(ROW, ("invented-skill", "Do the invented thing.", "Ask first.",
                         Jsonb({"runs": ["r1", "r2", "r3"]})))  # fmt: skip
        row = db.execute("SELECT skill,lesson,evidence FROM app.skill_revisions").fetchone()
    assert row == {"skill": "invented-skill", "lesson": "Ask first.",
                   "evidence": {"runs": ["r1", "r2", "r3"]}}  # fmt: skip


@pytest.mark.parametrize("query", ["UPDATE app.skill_revisions SET lesson='x'",
                                   "DELETE FROM app.skill_revisions"])  # fmt: skip
def test_the_application_role_cannot_change_or_remove_a_revision(revisions, query):
    with pytest.raises(psycopg.errors.InsufficientPrivilege), \
            Database(revisions["runtime"]).connect() as db:  # fmt: skip
        db.execute(query)


@pytest.mark.parametrize(
    "values",
    [
        ("Bad Name", "b", "l", {}),  # skill is a slug
        ("ok", "", "l", {}),  # a body
        ("ok", "b", "", {}),  # a lesson
        ("ok", "b", "two\nlines", {}),  # one-line lesson
        ("ok", "b", "l", ["not", "an", "object"]),  # evidence is an object
    ],
)
def test_the_database_refuses_a_malformed_revision(revisions, values):
    with pytest.raises(psycopg.errors.CheckViolation), \
            Database(revisions["runtime"]).connect() as db:  # fmt: skip
        db.execute(ROW, (*values[:3], Jsonb(values[3])))


def test_an_agent_run_has_exactly_one_source_and_the_cycle_is_one(revisions):
    with Database(revisions["runtime"]).connect() as db:
        db.execute("INSERT INTO app.agent_runs(skill_cycle,agent_id,model_id,state) "
                   "VALUES (%s,'yggdras','claude-haiku-5-5','completed')", (uuid.uuid4(),))  # fmt: skip
    with pytest.raises(psycopg.errors.CheckViolation), \
            Database(revisions["runtime"]).connect() as db:  # fmt: skip
        db.execute("INSERT INTO app.agent_runs(agent_id,model_id) VALUES ('yggdras','m')")
