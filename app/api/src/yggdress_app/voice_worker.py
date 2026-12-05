"""Optional local LiveKit worker. No network/model work occurs at import time."""

import asyncio
import json
import logging
import os
from pathlib import Path
from uuid import UUID

# Male British voice (Cartesia "Classy British Man" via LiveKit Inference); YGGDRAS_VOICE_ID overrides.
VOICE = "a0e99841-438c-4a64-b679-ae501e7d6091"
OPENING = "Hello, sir, Yggdras here. What can I do for you?"


def configured(home):
    from .voice_runtime import load_voice_environment

    config = json.loads((home / "runtime.json").read_text())
    load_voice_environment(config["brain_env"])
    return config


class CallYggdras:
    """The full Yggdras role, bound to one reminder call.

    Given the call's own history (the list the call adds every turn to), Yggdras hears the
    whole call so far, including what was said before the hand-off (Manoj, 2026-12-05: the
    call agent needs a working memory until the call ends). Without it, it keeps its own."""

    def __init__(self, runtime, call_id, history=None):
        self.runtime, self.call_id = runtime, call_id
        self.shared = history is not None
        self.history = history if history is not None else []

    def pending(self):
        return bool(self.runtime.pending(self.call_id))

    def turn(self, text):
        answer = self.runtime.turn(self.call_id, text, self.history)
        if not self.shared:  # the call adds this turn to a shared history itself
            self.history += [
                {"role": "user", "content": text},
                {"role": "assistant", "content": answer},
            ]
        return answer


def reminder_answerer(database, runtime, agent_config, call_id, call_history=None):
    """The fast answerer for the newest reminder on this call (the one that rang it, or one
    announced into it), or None for a call Manoj started. If the background briefing is
    missing or failed, a plain one is built from the item; end check-ins never use one."""
    from functools import partial

    from . import call_work
    from .call_briefs import (
        BRIEF_MODEL,
        Answerer,
        Brief,
        BriefStore,
        act,
        ask_lia,
        clarify_level,
        end_summary,
        fallback_summary,
        is_end,
        item_for,
        linked_slugs,
        previous_item,
    )

    with database.connect() as db:
        schedule, brief = BriefStore().for_call(db, call_id)
        if not schedule or schedule["source_type"] not in ("event", "routine", "task"):
            return None
        if brief is None or is_end(schedule):
            item = item_for(db, schedule)
            if item is None:
                return None
            summary = end_summary(item) if is_end(schedule) else fallback_summary(item)
            brief = Brief(schedule["source_key"], item["title"], schedule["due_at"], "failed",
                          summary=summary, context=item.get("description") or "")  # fmt: skip
        follow_up = None
        if schedule["source_type"] == "routine" and not is_end(schedule):
            from .call_outcomes import follow_up as earlier
            from .call_outcomes import occurrence

            routine_item = item_for(db, schedule)
            if routine_item:
                follow_up = earlier(db, schedule["source_id"], occurrence(routine_item)[2])
        # The last five journal lines on this item, read once (Manoj, 2026-11-29): "last
        # time you said..." without the cost and drift of older journals.
        current = item_for(db, schedule)
        slugs = linked_slugs(db, current) if current else []
        # The item that just ended, whose after-call gave way to this one (2026-11-30).
        previous = None
        if current and not is_end(schedule) and not clarify_level(schedule["source_key"]):
            pref = db.execute("SELECT * FROM app.call_preferences").fetchone() or {}
            previous = previous_item(db, current, events=pref.get("calendar_ends", True),
                                     tasks=pref.get("tasks", True))  # fmt: skip
    history = call_work.recent_lines(
        runtime.notes, slugs, words=[current["title"]] if current else []
    )
    # The one backup lookup goes through Lia, the single door to the notes; anything else
    # (calendar, tasks, reminders, suggestions) is handed to the full Yggdras role.
    return Answerer(
        database, call_id, schedule, brief, agent_config["model_factory"](BRIEF_MODEL),
        lookup=partial(ask_lia, agent_config.get("lia"), runtime.notes, brief.title),
        yggdras=CallYggdras(runtime, call_id, call_history),
        follow_up=follow_up,
        previous=previous,
        history=history,
        actions=partial(act, database, call_id, schedule, notes=runtime.notes),
    )  # fmt: skip


def watch_session(audio):
    """YGGDRAS_VOICE_DEBUG=1 only: what the call session does, step by step, so a silent
    call can be diagnosed from the host's logs. Event kinds, states, errors and timings;
    never transcripts or spoken text."""
    log = logging.getLogger("yggdras.voice")

    def describe(error):
        return f"{type(error).__name__} recoverable={getattr(error, 'recoverable', None)} {str(error)[:200]}"

    audio.on(
        "agent_state_changed",
        lambda e: log.error("debug agent state %s -> %s", e.old_state, e.new_state),
    )
    audio.on(
        "user_state_changed",
        lambda e: log.error("debug user state %s -> %s", e.old_state, e.new_state),
    )
    audio.on(
        "speech_created",
        lambda e: log.error("debug speech created source=%s", getattr(e, "source", "?")),
    )
    audio.on(
        "user_input_transcribed",
        lambda e: log.error("debug transcript final=%s", getattr(e, "is_final", "?")),
    )
    audio.on(
        "error",
        lambda e: log.error(
            "debug session error from %s: %s",
            type(getattr(e, "source", None)).__name__,
            describe(e.error),
        ),
    )
    audio.on("close", lambda e: log.error("debug session closed: %s", getattr(e, "reason", "?")))

    def metrics(event):
        m = event.metrics
        log.error(
            "debug metrics %s %s",
            type(m).__name__,
            {
                k: getattr(m, k)
                for k in ("ttfb", "duration", "audio_duration", "characters_count", "error")
                if hasattr(m, k)
            },
        )

    audio.on("metrics_collected", metrics)


def hang_up_words(database, call_id, call_llm, words: str, history) -> dict:
    """Act on what he said as he hung up, or ring back to ask (call_briefs.after_hang_up).
    A call he started himself has no item to act on: the words go on its record."""
    from .call_briefs import _note, after_hang_up

    focus = call_llm.answerer
    if focus is None:
        with database.connect() as db:
            _note(db, call_id, f"Heard as you hung up: {words}")
        return {"noted": True}
    asked = next((m["content"] for m in reversed(history)
                  if m["role"] == "assistant" and isinstance(m["content"], str)),
                 focus.first_words())  # fmt: skip
    pending = focus.yggdras is not None and focus.yggdras.pending()
    return after_hang_up(database, call_id, focus.schedule, words, actions=focus.actions,
                         title=focus.brief.title, asked=asked,
                         asking="pending" if pending else focus.asking,
                         previous=focus.previous, model=focus.model)  # fmt: skip


async def voice_session(ctx):
    try:
        metadata = json.loads(ctx.job.metadata)
        identifier = UUID(metadata["call_id"])
    except (ValueError, KeyError, TypeError):
        return
    if metadata.get("purpose") == "daily-routine":
        from .routine_voice_agent import reminder_session

        return await reminder_session(ctx, identifier, metadata.get("capability", ""))

    from livekit.agents import Agent, AgentSession, inference

    from .agent_worker import private_agent_configuration
    from .database import Database
    from .local_runtime import brain_http
    from .notes_proxy import NotesProxy
    from .voice_runtime import VoiceRuntime

    config = configured(Path(os.environ["YGGDRAS_VOICE_HOME"]))
    database = Database(config["database_url"])
    agent_config = private_agent_configuration(config)
    runtime = VoiceRuntime(
        database,
        NotesProxy(brain_http(config["brain_env"])),
        agent_config["model_factory"](agent_config["default_model"]),
        lia=agent_config.get("lia"),
    )
    with database.connect() as db:
        call = db.execute(
            "SELECT * FROM app.calls WHERE id=%s AND room=%s AND state='answered' "
            "AND NOT EXISTS (SELECT 1 FROM app.routine_voice_bindings WHERE call_id=app.calls.id)",
            (identifier, ctx.job.room.name),
        ).fetchone()
    if not call:
        return
    history = []

    from .livekit_adapter import CallLLM

    # A reminder call (rung by a schedule) answers from its prepared briefing: fast.
    # A call Manoj starts himself uses the full Yggdras role until a reminder is announced.
    answerer = reminder_answerer(database, runtime, agent_config, identifier, history)

    def hang_up():
        # Let the goodbye play, then end the call; finish() records it and tells clients.
        async def later():
            await asyncio.sleep(4)
            ctx.shutdown(reason="Manoj ended the call")

        asyncio.get_running_loop().create_task(later())

    call_llm = CallLLM(runtime, identifier, history, hang_up, answerer)
    finals: list[str] = []  # every final transcript of his speech, answered or not
    with database.connect() as db:
        # Reminders already on this call (the one that rang it) are not announced again.
        announced = {r["id"] for r in db.execute(
            "SELECT id FROM app.call_schedules WHERE call_id=%s", (identifier,)).fetchall()}  # fmt: skip
    started = []

    def announce_due():
        """A reminder that came due during this call (the scheduler attached it here
        instead of ringing a second call): speak it now and put it in focus."""
        with database.connect() as db:
            fresh = [r for r in db.execute(
                "SELECT id FROM app.call_schedules WHERE call_id=%s AND state='rung' ORDER BY due_at",
                (identifier,)).fetchall() if r["id"] not in announced]  # fmt: skip
        if not fresh or not started:
            return None
        announced.update(r["id"] for r in fresh)
        focus = reminder_answerer(database, runtime, agent_config, identifier, history)
        if focus is None:
            return None
        call_llm.answerer = focus
        text = focus.announcement()
        history.append({"role": "assistant", "content": text})
        return text  # spoken by the caller on the event loop (AgentSession is not thread-safe)

    audio = AgentSession(
        llm=call_llm,
        # The speech-to-text service decides when Manoj has finished speaking. A local VAD
        # ran "slower than realtime" on this laptop and his turns were never detected.
        stt=inference.STT(
            model=os.environ.get("YGGDRAS_VOICE_STT", "deepgram/nova-3-general"), language="en"
        ),
        turn_detection="stt",
        tts=inference.TTS(
            model=os.environ.get("YGGDRAS_VOICE_TTS", "cartesia/sonic-3"),
            voice=os.environ.get("YGGDRAS_VOICE_ID", VOICE),
        ),
    )

    if os.environ.get("YGGDRAS_VOICE_DEBUG") == "1":
        watch_session(audio)

    @audio.on("user_input_transcribed")
    def on_heard(event):
        if getattr(event, "is_final", False) and str(getattr(event, "transcript", "")).strip():
            finals.append(str(event.transcript))

    @audio.on("error")
    def on_audio_error(event):
        if getattr(event.error, "recoverable", False):
            return
        with database.connect() as db:
            db.execute(
                "UPDATE app.calls SET media_state='failed',failure='Voice transport failed',version=version+1 WHERE id=%s AND state='answered'",
                (identifier,),
            )
        ctx.shutdown(reason="Voice transport unavailable")

    def still_answered():
        with database.connect() as db:
            db.execute(
                "INSERT INTO app.voice_worker_lease(name) VALUES ('yggdras-voice') ON CONFLICT(name) DO UPDATE SET seen_at=now()"
            )
            return bool(db.execute(
                "SELECT 1 FROM app.calls WHERE id=%s AND state='answered'", (identifier,)
            ).fetchone())  # fmt: skip

    async def monitor():
        while True:
            # Off the event loop: this ran on it, and a slow database connect (up to 5 s)
            # froze the audio mid-sentence (Manoj, 2026-12-05: "the voice was breaking").
            try:
                active = await asyncio.to_thread(still_answered)
            except Exception as exc:  # noqa: BLE001 -- a database hiccup never ends the call
                logging.getLogger("yggdras.voice").error(
                    "call check failed: %s", type(exc).__name__
                )
                active = True
            if not active:
                await audio.aclose()
                return
            try:
                text = await asyncio.to_thread(announce_due)
                if text:
                    audio.say(text)
            except Exception as exc:  # noqa: BLE001 -- an announcement never ends the call
                logging.getLogger("yggdras.voice").error("announce failed: %s", type(exc).__name__)
            await asyncio.sleep(10)

    async def finish():
        # A reminder attached to this call that was never spoken goes back to the queue:
        # it rings on its own (or shows as missed if too late). Never lost with the call.
        with database.connect() as db:
            db.execute(
                "UPDATE app.call_schedules SET state='pending',call_id=NULL "
                "WHERE call_id=%s AND state='rung' AND NOT (id = ANY(%s))",
                (identifier, list(announced)),
            )
        # He hung up right after speaking (Manoj, 2026-11-30): a turn still running finishes
        # first (never act twice); words no turn answered are acted on, or asked again.
        for _ in range(30):
            if not call_llm.busy:
                break
            await asyncio.sleep(0.5)
        from .call_briefs import unheard

        words = unheard(finals, call_llm.handled)
        if words:
            try:
                await asyncio.to_thread(hang_up_words, database, identifier, call_llm, words,
                                        history)  # fmt: skip
            except Exception as exc:  # noqa: BLE001 -- never log his words
                logging.getLogger("yggdras.voice").error(
                    "hang-up handling failed: %s", type(exc).__name__
                )
        # Summaries stay in app storage; raw audio/transcripts are not retained.
        summary = await asyncio.to_thread(runtime.summarize, history)
        with database.connect() as db:
            row = db.execute(
                "UPDATE app.calls SET summary=CASE WHEN summary='' THEN %s ELSE summary END,state='ended',media_state=CASE WHEN media_state='failed' THEN 'failed' ELSE 'ended' END,ended_at=coalesce(ended_at,now()),version=version+1 WHERE id=%s RETURNING *",
                (summary, identifier),
            ).fetchone()
            if row:
                from .call_service import CallService
                from .security import token_hash

                service = CallService(database)
                service.auth_fingerprint = token_hash(config["password_hash"])
                service.event(db, row)
        task.cancel()

    ctx.add_shutdown_callback(finish)
    task = asyncio.create_task(monitor())
    from .morning_brief import with_brief

    stage = "connect"
    from .morning_brief import for_call
    from .voice_runtime import VoiceTools

    # The first call of his day opens with today's plan (Manoj, 2026-12-05). Read while
    # the call connects, so the pickup does not wait for it.
    briefing = asyncio.create_task(
        asyncio.to_thread(for_call, database, VoiceTools(database, runtime.notes), identifier)
    )

    async def brief_text():
        try:
            return await asyncio.wait_for(briefing, timeout=8)
        except Exception as exc:  # noqa: BLE001 -- the call goes ahead without the brief
            logging.getLogger("yggdras.voice").error("morning brief failed: %s", type(exc).__name__)
            return None

    try:
        await ctx.connect()
        from .security import token_hash

        stage = "wait for caller"

        expected = "client-" + token_hash(call["answer_session"] + call["answered_by"])[:24]
        await asyncio.wait_for(ctx.wait_for_participant(identity=expected), timeout=45)
        stage = "start session"
        await audio.start(
            room=ctx.room,
            agent=Agent(
                instructions="You are Yggdras. Use the existing application coordinator for each spoken turn."
            ),
            # Never record: without this, LiveKit follows the cloud project's setting and
            # uploads audio, transcripts and logs. Calls are not recorded (planning invariant).
            record=False,
        )
        started.append(True)
        if answerer:
            # The summary was written in the background: speak it at once, no model call.
            opening = with_brief(answerer.opening(), await brief_text())
            history.append({"role": "assistant", "content": opening})
            stage = "speak summary"
            audio.say(opening)  # plays in the background; setup must not wait on playout
        else:
            # A fixed greeting, spoken at once. Generating it ran the full Yggdras role (several
            # model calls) and on the hosted server Manoj heard nothing for over a minute.
            opening = with_brief(OPENING, await brief_text())
            history.append({"role": "assistant", "content": opening})
            stage = "speak greeting"
            audio.say(opening)
    except Exception as exc:  # noqa: BLE001 -- credentials and transcripts must never enter logs
        # Only the step and the error type: never its message, which may hold private data.
        logging.getLogger("yggdras.voice").error(
            "voice session failed at %s: %s", stage, type(exc).__name__
        )
        with database.connect() as db:
            db.execute(
                "UPDATE app.calls SET state='ended',media_state='failed',failure='Voice transport failed',ended_at=now(),version=version+1 WHERE id=%s",
                (identifier,),
            )
        task.cancel()
        raise RuntimeError("Voice transport unavailable.") from None


# Imported once before any call, never on a call's audio loop.
PRELOAD = (
    "fastapi",
    "starlette.concurrency",
    "yggdress_app.agent_tools",
    "yggdress_app.agent_orchestrator",
    "yggdress_app.call_briefs",
    "yggdress_app.livekit_adapter",
    "yggdress_app.notes_proxy",
    "yggdress_app.voice_runtime",
)


def warm_up(_process=None):
    """Import the call code at process start, never during the call."""
    import importlib

    for name in PRELOAD:
        importlib.import_module(name)


def main():
    import argparse
    import sys

    from . import voice

    parser = argparse.ArgumentParser()
    parser.add_argument("--home", type=Path, required=True)
    args = parser.parse_args()
    config = configured(args.home)
    if os.environ.get("YGGDRAS_CALLS_MODE") != "live" or voice.missing(voice.LIVEKIT_VARS):
        raise SystemExit(
            "Voice is disabled. Configure LiveKit and explicitly enable live mode first."
        )
    os.environ["YGGDRAS_VOICE_HOME"] = str(args.home)
    from livekit import agents
    from livekit.agents import AgentServer

    from .database import Database

    database = Database(config["database_url"])
    # INFO adds job and connection events only; transcripts and credentials are not logged.
    level = "info" if os.environ.get("YGGDRAS_VOICE_DEBUG") == "1" else "error"

    # One call slot stays warm so LiveKit's job assignment is answered in time.
    # Load is "a call is running", not the laptop's CPU: brief CPU spikes from other local
    # services marked this one-person worker full, and LiveKit stopped sending it calls.
    def load(server):
        return 1.0 if server.active_jobs else 0.0

    idle = int(os.environ.get("YGGDRAS_VOICE_IDLE_PROCESSES", "1"))  # 0 on a small host
    # Each call's process imports the call code when it starts, before the call's audio
    # loop runs (2026-12-05): importing FastAPI and the app inside the call held the loop
    # 2-3 s at pickup. No forkserver: a second resident copy would not fit the 1 GB host.
    server = AgentServer(host="127.0.0.1", port=0, num_idle_processes=idle, log_level=level,
                         initialize_process_timeout=60.0, setup_fnc=warm_up,
                         load_fnc=load, load_threshold=0.5)  # fmt: skip
    from .voice import agent_name

    server.rtc_session(agent_name=agent_name())(voice_session)
    heartbeat_task = None

    def beat():
        with database.connect() as db:
            db.execute(
                "INSERT INTO app.voice_worker_lease(name) VALUES ('yggdras-voice') ON CONFLICT(name) DO UPDATE SET seen_at=now()"
            )

    async def heartbeat():
        while True:
            # Off the event loop: a blocking database call here stalled LiveKit's connection.
            # One failed beat must not end the heartbeat: a single connection timeout did,
            # and calls showed as "off" until the next restart (2026-12-05).
            try:
                await asyncio.to_thread(beat)
            except Exception as exc:  # noqa: BLE001 -- keep beating; the next try may work
                logging.getLogger("yggdras.voice").error("heartbeat failed: %s", type(exc).__name__)
            await asyncio.sleep(10)

    def on_registered(*_):
        nonlocal heartbeat_task
        if heartbeat_task is None or heartbeat_task.done():
            heartbeat_task = asyncio.create_task(heartbeat())

    server.on("worker_registered", on_registered)
    sys.argv = [sys.argv[0], "start"]
    agents.cli.run_app(server)


if __name__ == "__main__":
    main()
