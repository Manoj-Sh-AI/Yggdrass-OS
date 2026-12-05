"""2026-12-05: a call invented how much of each food to eat, and a call's pickup held the
audio loop 2-3 s importing the app."""

import pytest


def test_every_call_prompt_forbids_numbers_that_are_not_in_the_data():
    from yggdress_app import call_briefs

    for prompt in (call_briefs.BRIEF_SYSTEM, call_briefs.ANSWER_SYSTEM, call_briefs.PERSONA):
        assert call_briefs.NO_INVENTED_NUMBERS in prompt
    assert "suggestion" in call_briefs.NO_INVENTED_NUMBERS


def test_a_calls_process_imports_the_call_code_before_the_call_starts():
    import inspect
    import sys

    pytest.importorskip("livekit.agents")  # the voice extra, as in test_call_briefs
    from yggdress_app import voice_worker

    assert "setup_fnc=warm_up" in inspect.getsource(voice_worker.main)
    voice_worker.warm_up(None)
    assert all(name in sys.modules for name in voice_worker.PRELOAD)
