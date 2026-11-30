# Tasks ring, after-calls, act on hang-up, no quiet hours

Date: 2026-11-30. Decided by: Manoj, after a task he added did not ring.

## What

- **No quiet hours.** Calls, routine notices and nudges go out at any hour. The
  `quiet_start`/`quiet_end` columns stay until a contract release; older phones still send
  them and they are ignored.
- **Tasks ring.** A task with a deadline rings 5 minutes before its work slot. The slot ends
  at the deadline and starts the estimate earlier (deadline 20:30, 15 min: slot 20:15–20:30,
  call 20:10). A "Task deadlines" switch, on by default. Its column comes in a follow-up release
  (migration 048, expand-contract): an older server rejects a settings save that carries a
  column it does not know, so this release works without it and task calls stay on until
  then. Routine occurrences
  still ring as routines; a task linked to an event rings with the event. Remove on a task
  call skips the task.
- **After-calls.** Events and tasks ring 5 minutes after they end. When another item starts
  within 30 minutes of that end, there is no separate after-call: the next item's start
  call first asks how the previous one went. Done, not done, or progress in his own words
  is logged to the outcome trail and the journal. An automatic "slot ended" mark does not
  count as his answer.
- **He hangs up after speaking.** Final transcripts that no turn answered are handled
  after the call. A clear answer is acted on: start, done or not done, move, or a journal
  line. Anything unclear rings him back 2 minutes later with a question that quotes his
  words. So do a removal or a change Yggdras read back, because those need his spoken yes.
  If that ring-back is missed, it rings once more 5 minutes later. After that the question
  waits on the call record. A call he started himself keeps the words on its record.

## Why

He wants every timed thing to reach him. He also wants the brain never to guess when he
was cut off: "ringing for clarity is one of the very important bit which reduces
hallucinations". Plain words are classified by code first; one small model call is made
only when code cannot tell.

## Choices made in code

- Task calls reuse the `event_start`/`event_end` kinds with `source_type='task'`, and
  ring-backs use `one_off` with a `clarify:<n>:` key. Neither needs a schema change.
- The worker waits up to 15 seconds for a turn still running before it checks for
  unanswered words, so nothing is acted on twice.
