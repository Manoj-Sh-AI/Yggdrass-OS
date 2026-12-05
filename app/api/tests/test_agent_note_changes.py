"""Chat can edit and delete brain notes as approval cards (Manoj, 2026-12-05: "if I tell
chat to do some CRUD operations on the brain ... it says it's not possible")."""

import pytest

from yggdress_app import agent_notes
from yggdress_app.agent_tools import NoteChange, Proposal, change_note, edited_body

NOTE = "---\nname: Swim\n---\n\n## Summary\n\nPools.\n\n## Facts\n\n- Pool A opens at 7\n- Pool B is closed\n\n## Links\n\n- related_to [[x]]\n"


def test_an_edit_adds_replaces_and_removes_exact_fact_lines():
    change = NoteChange(slug="swim", add=["Pool C is new"],
                        replace=[{"old": "- Pool A opens at 7", "new": "- Pool A opens at 6"}],
                        remove=["- Pool B is closed"])  # fmt: skip
    out = edited_body(NOTE, change)
    facts = out.split("## Facts\n\n")[1].split("\n\n## Links")[0].split("\n")
    assert facts == ["- Pool A opens at 6", "- Pool C is new"]
    assert out.endswith("## Links\n\n- related_to [[x]]\n")


def test_an_edit_of_a_fact_that_is_gone_is_refused():
    with pytest.raises(ValueError):
        edited_body(NOTE, NoteChange(slug="swim", remove=["- not there"]))


def test_change_note_proposes_cards_and_never_writes():
    edit = agent_notes.propose_change({"slug": "swim", "add": ["Pool C"], "title": "Swim"})
    assert edit.operation == "note.update" and "Swim" in edit.explanation
    gone = agent_notes.propose_change({"slug": "swim", "delete": True})
    assert gone.operation == "note.remove" and gone.data == {"slug": "swim"}
    with pytest.raises(ValueError):
        Proposal(operation="note.update", data={"slug": "swim"}, explanation="nothing")


def test_an_approved_edit_goes_through_the_brains_checked_preview_and_confirm():
    calls = []

    class Notes:
        def get(self, owner, slug):
            return {"note": {"rawBody": NOTE, "fetchToken": "t1", "version": "v1"}}

        def preview(self, owner, slug, token, body):
            calls.append(("preview", token, "Pool C" in body))
            return {"token": "p1"}

        def confirm(self, owner, token):
            calls.append(("confirm", token))
            return {"ok": True}

        def delete(self, owner, slug, version):
            calls.append(("delete", slug, version))
            return {"deleted": True}

    change_note(Notes(), agent_notes.propose_change({"slug": "swim", "add": ["Pool C"]}))
    change_note(Notes(), agent_notes.propose_change({"slug": "swim", "delete": True}))
    assert calls == [("preview", "t1", True), ("confirm", "p1"), ("delete", "swim", "v1")]


def test_yggdras_is_told_it_can_change_things_and_to_weigh_tasks_like_events():
    import inspect

    from yggdress_app.agent_orchestrator import Yggdras

    source = inspect.getsource(Yggdras.steps)
    assert "Never tell him a change is not possible" in source
    assert "events AND his tasks" in source and "CHANGE_TOOL" in source
