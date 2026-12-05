"""Use the installed media SDK with a scripted existing Yggdras model; never paid APIs."""

import asyncio
import pickle
from uuid import uuid4

import pytest

from yggdress_app.agent_models import ModelReply
from yggdress_app.voice_runtime import VoiceRuntime


def test_worker_entrypoint_is_picklable_for_windows_spawn():
    from yggdress_app.voice_worker import voice_session

    assert pickle.loads(pickle.dumps(voice_session)) is voice_session


def test_sdk_adapter_runs_a_scripted_existing_role_and_summarizes_in_app(postgres):
    pytest.importorskip("livekit.agents")
    from livekit.agents import llm

    from yggdress_app.database import Database
    from yggdress_app.livekit_adapter import CallLLM

    database = Database(postgres["runtime"])
    identifier = uuid4()
    with database.connect() as db:
        db.execute(
            "INSERT INTO app.calls(id,direction,room,state,simulated) VALUES (%s,'inbound',%s,'answered',true)",
            (identifier, "fixture-" + identifier.hex),
        )

    class Scripted:
        def __init__(self):
            self.calls = 0

        def complete(self, system, messages, tools):
            self.calls += 1
            return ModelReply(
                [
                    {
                        "type": "text",
                        "text": "The invented meeting is ready."
                        if self.calls == 1
                        else "Discussed an invented meeting. No changes were applied.",
                    }
                ]
            )

    class NoNotes:
        def search(self, *_):
            raise AssertionError("This simple voice turn needs no note retrieval.")

    model = Scripted()
    runtime = VoiceRuntime(database, NoNotes(), model)
    history = []

    async def run():
        context = llm.ChatContext()
        context.add_message(role="user", content="Brief me about an invented meeting.")
        adapter = CallLLM(runtime, identifier, history)
        async with adapter.chat(chat_ctx=context) as stream:
            chunks = [chunk.delta.content or "" async for chunk in stream if chunk.delta]
            return "".join(chunks)

    # The hold phrase is spoken first, so the line is never silent while the role works.
    spoken = asyncio.run(run())
    assert spoken.startswith("One moment.") and spoken.endswith("The invented meeting is ready.")
    assert len(history) == 2
    summary = runtime.summarize(history)
    assert summary == "Discussed an invented meeting. No changes were applied."
    assert model.calls == 2
    with database.connect() as db:
        db.execute("UPDATE app.calls SET summary=%s WHERE id=%s", (summary, identifier))
        assert (
            db.execute("SELECT summary FROM app.calls WHERE id=%s", (identifier,)).fetchone()[
                "summary"
            ]
            == summary
        )


def test_turns_are_detected_by_speech_to_text_not_a_local_vad():
    """A local VAD ran slower than realtime on the laptop and Manoj's turns were never
    detected; the speech-to-text service ends turns. No plugin registers inside a call."""
    import inspect

    from yggdress_app import voice_worker

    session = inspect.getsource(voice_worker.voice_session)
    main = inspect.getsource(voice_worker.main)
    assert 'turn_detection="stt"' in session and "vad=" not in session
    assert "livekit.plugins" not in session and "silero" not in main
    assert "initialize_process_timeout=60.0" in main
    assert "num_idle_processes=idle" in main and "asyncio.to_thread(beat)" in main
    assert 'YGGDRAS_VOICE_IDLE_PROCESSES", "1"' in main  # one warm process unless told 0
    assert "load_fnc=load" in main  # busy means a call is running, never laptop CPU


def test_yggdras_speaks_with_a_male_british_voice_by_default():
    from yggdress_app import voice_worker

    assert voice_worker.VOICE == "a0e99841-438c-4a64-b679-ae501e7d6091"


def test_a_call_is_never_recorded_whatever_the_cloud_project_says():
    """LiveKit defaults to the cloud project's recording setting (audio, transcript, logs)."""
    import inspect

    from yggdress_app import voice_worker

    assert "record=False" in inspect.getsource(voice_worker.voice_session)


def test_a_spoken_yes_applies_the_change_waiting_on_the_call_and_no_drops_it(postgres):
    """The same execute path as the Calls review's Accept; Manoj's spoken yes approves."""
    import json

    from psycopg.types.json import Jsonb

    from yggdress_app.database import Database

    database = Database(postgres["runtime"])
    runtime = VoiceRuntime(database, None, None)
    call = uuid4()

    def waiting(title):
        payload = {"operation": "event.create", "explanation": f"Add {title} at 15:00.",
                   "data": {"title": title, "start": "2030-04-11T15:00:00+02:00",
                            "end": "2030-04-11T16:00:00+02:00", "timezone": "Europe/Berlin"}}  # fmt: skip
        with database.connect() as db:
            db.execute("INSERT INTO app.call_reviews(id,call_id,payload) VALUES (%s,%s,%s)",
                       (uuid4(), call, Jsonb(payload)))  # fmt: skip

    with database.connect() as db:
        db.execute(
            "INSERT INTO app.calls(id,direction,room,state,simulated) VALUES (%s,'inbound',%s,'answered',true)",
            (call, "fixture-" + call.hex),
        )
    waiting("Invented accepted event")
    assert runtime.turn(call, "yes", []) == "Done."
    waiting("Invented declined event")
    assert runtime.turn(call, "no thanks", []) == "Alright, I've left everything as it was."
    with database.connect() as db:
        titles = {
            r["title"] for r in db.execute("SELECT title FROM app.calendar_events").fetchall()
        }
        states = [r["state"] for r in db.execute(
            "SELECT state FROM app.call_reviews WHERE call_id=%s ORDER BY created_at", (call,)).fetchall()]  # fmt: skip
        summary = db.execute("SELECT summary FROM app.calls WHERE id=%s", (call,)).fetchone()[
            "summary"
        ]
    assert "Invented accepted event" in titles and "Invented declined event" not in titles
    assert states == ["accepted", "dismissed"]
    assert "Applied: Add Invented accepted event" in summary and "Declined:" in summary
    assert json.dumps(runtime.pending(call)) == "[]"


def test_a_call_opens_with_an_instant_fixed_greeting_not_a_model_turn():
    """Generating the greeting ran the full Yggdras role; on the hosted server the caller
    heard silence for over a minute. The opening is fixed text spoken at once."""
    import inspect

    from yggdress_app import voice_worker

    session = inspect.getsource(voice_worker.voice_session)
    assert "with_brief(OPENING, await brief_text())" in session and "audio.say(opening)" in session
    assert "generate_reply" not in session
    assert voice_worker.OPENING.strip()


def test_a_slow_turn_says_one_moment_before_the_full_role_runs():
    pytest.importorskip("livekit.agents")
    from yggdress_app.livekit_adapter import HOLD, answer_turn

    order = []

    class Runtime:
        class database:
            @staticmethod
            def connect():
                class Db:
                    def __enter__(self):
                        return self

                    def __exit__(self, *_):
                        return False

                    def execute(self, *_):
                        class Row:
                            def fetchone(self):
                                return {"?column?": 1}

                        return Row()

                return Db()

        def turn(self, *_):
            order.append("turn")
            return "Done."

    class Owner:
        answerer = None
        runtime = Runtime()
        identifier = uuid4()
        history = ()

    assert answer_turn(Owner(), "What is on today?", order.append) == "Done."
    assert order == [HOLD, "turn"]


def test_debug_watch_registers_session_events_without_text():
    """YGGDRAS_VOICE_DEBUG=1 logs what a silent call did: events, states, errors."""
    from yggdress_app import voice_worker

    class Session:
        def __init__(self):
            self.handlers = {}

        def on(self, name, handler):
            self.handlers[name] = handler

    session = Session()
    voice_worker.watch_session(session)
    assert {
        "agent_state_changed",
        "speech_created",
        "error",
        "metrics_collected",
        "close",
    } <= set(session.handlers)


def test_voice_agent_name_defaults_and_can_be_overridden(monkeypatch):
    from yggdress_app import local_runtime, voice

    monkeypatch.delenv("YGGDRAS_VOICE_AGENT", raising=False)
    assert voice.agent_name() == "yggdras-voice"
    monkeypatch.setenv("YGGDRAS_VOICE_AGENT", "yggdras-voice-local")
    assert voice.agent_name() == "yggdras-voice-local"
    # The local runtime hands it on to the voice worker (clean_environment drops YGGDRAS_*).
    assert local_runtime.voice_settings()["YGGDRAS_VOICE_AGENT"] == "yggdras-voice-local"


def test_the_call_loop_never_waits_on_the_database_and_the_heartbeat_survives_a_timeout():
    """2026-12-05: the call's 10-second check connected to the database on the audio loop,
    so a slow connect broke Yggdras's voice; one connection timeout ended the heartbeat for
    good and the phone showed "Calls are off" until a restart."""
    import inspect
    import textwrap

    from yggdress_app import voice_worker

    session = inspect.getsource(voice_worker.voice_session)
    monitor = textwrap.dedent(session.split("async def monitor():")[1].split("async def finish")[0])
    assert "database.connect" not in monitor
    assert "asyncio.to_thread(still_answered)" in monitor and "except Exception" in monitor
    main = inspect.getsource(voice_worker.main)
    heartbeat = main.split("async def heartbeat():")[1].split("def on_registered")[0]
    assert heartbeat.index("try:") < heartbeat.index("asyncio.to_thread(beat)")
    assert "except Exception" in heartbeat


def test_every_call_turn_knows_the_date_and_time_on_manojs_clock():
    """2026-12-05: asked for today's calendar on a call, Yggdras read 29 November and did
    not know the time."""
    from datetime import UTC, datetime

    from yggdress_app.voice_runtime import right_now

    said = right_now("Europe/Berlin", datetime(2026, 12, 5, 1, 50, tzinfo=UTC))
    assert "Saturday 05 December 2026, 02:50" in said and "today is 2026-12-05" in said
    assert "never ask for the date or timezone" in said


def test_a_call_remembers_everything_said_until_it_ends():
    """2026-12-05: the call agent needs a working memory for the whole call. It used to
    see only the last four exchanges."""
    from yggdress_app.voice_runtime import call_memory

    turns = [{"role": "user", "content": f"turn {n}"} for n in range(40)]
    assert call_memory(turns) == turns  # a normal call is kept whole
    long = [{"role": "user", "content": "x" * 5000} for _ in range(5)]
    kept = call_memory(long, limit=12000)
    assert kept == long[-2:]  # only past the size limit do the oldest turns go
    assert call_memory([{"role": "user", "content": "y" * 20000}], limit=100)  # newest stays


def test_yggdras_on_a_reminder_call_hears_what_was_said_before_the_hand_off():
    from yggdress_app.voice_worker import CallYggdras

    seen = []

    class Runtime:
        def turn(self, call_id, text, history):
            seen.append(list(history))
            return "ok"

    call = [{"role": "assistant", "content": "Your swim is at six."},
            {"role": "user", "content": "Thanks."}]  # fmt: skip
    yggdras = CallYggdras(Runtime(), "call", call)
    assert yggdras.turn("move it to seven") == "ok"
    assert seen[0] == call
    assert len(call) == 2  # the call adds this turn itself; never twice


def test_a_call_gets_todays_agenda_from_free_code_in_local_time():
    """2026-12-05: replies were slow; 'what's on today' took four model calls in a row.
    The agenda is read by code, so one model call can answer it."""
    from datetime import UTC, date, datetime

    from yggdress_app.voice_runtime import agenda

    asked = []

    class Tools:
        def read(self, agent, values):
            asked.append((agent, values["start"], values["end"]))
            if agent == "calendar":
                return {"event": {"items": [
                    {"title": "Swim", "starts_at": "2026-12-05T17:00:00+00:00",
                     "ends_at": "2026-12-05T18:00:00+00:00"},
                    {"title": "Dentist", "starts_at": "2026-12-05T08:00:00+00:00",
                     "ends_at": "2026-12-05T09:00:00+00:00"},
                    {"title": "Gone", "starts_at": "2026-12-05T10:00:00+00:00",
                     "ends_at": "2026-12-05T11:00:00+00:00", "cancelled": True}]}}  # fmt: skip
            return {"task": {"items": [
                {"title": "Pay rent", "due_date": "2026-12-01", "done": False},
                {"title": "Old", "due_date": "2026-12-02", "done": True},
                {"title": "Call mum", "due_date": "2026-12-05", "done": False}]}}  # fmt: skip

    out = agenda(Tools(), "Europe/Berlin", datetime(2026, 12, 4, 23, 30, tzinfo=UTC))
    assert out["today"] == "2026-12-05"  # 00:30 in Berlin is already the 5th
    assert asked[0] == ("calendar", date(2026, 12, 5), date(2026, 12, 6))
    assert [e["title"] for e in out["events"]] == ["Dentist", "Swim"]
    assert out["events"][0]["starts"] == "Sat 05 Dec 09:00"
    assert [(t["title"], t["overdue"]) for t in out["open_tasks"]] == [
        ("Pay rent", True),
        ("Call mum", False),
    ]
