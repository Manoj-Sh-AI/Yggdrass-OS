# Journals are linked by free code; only the last five are read back

Date: 2026-11-29. Decided by Manoj (in chat, answering the options).

## Context

The daily journal (written by reminder calls, decision 20261129-calls-act-directly) was an
island in the brain: one note per day, no links. Manoj asked for journals connected "with
relationships", with as many links as make sense, and for Yggdras to refer to previous
journals on a topic: but only the last five, because "in time the number of days will
increase … repeated data will increase token cost, latency, and factual consistency will be
low".

## Decision

Within the frozen format (no amendment needed):

- A new journal note has type `journal` (A20). Existing ones are left as they are.
- Each call line links the day's journal, by free code (principle 3, never a model):
  - `about` each note the event or task is linked to (`event_note_links`, `task_note_links`);
  - `about` the item's folder hub (`03-work-career` → `hub-work-career`); user folders (20+)
    and `cross` have no hub, so no link;
  - the previous journal `precedes` the new day's (only forward verbs are written; the
    inverse `follows` is added by the map);
  - any existing note whose title (4+ characters, whole words, once) is named in the line
    gets a `[[slug]]` mention (A20: links in a journal's free text are mentions). Hubs and
    journals are never mentioned.
- `call_work.recent_lines` reads back at most **5** lines, newest first, dated, from at most
  the 30 newest journals that are about, mention, or name the topic.
  - Calls: read once when the call starts, in the cached briefing (`recent_journal`).
  - Chat: a read-only `recent_journal` tool. Lia, the answering pipeline, is not changed: the
    answering rung changes only with a pre-registered eval (principle 6).

## Why

- Deterministic links are free and exact; discovery (rung 6) can later use them.
- Five lines, not whole journals: bounded tokens and latency, and less stale data to
  contradict newer facts.

## Not done

- No backfill of links for journals written before this change.
- Journal lines are not yet ranked by relevance beyond "about / mentions / names the topic".
