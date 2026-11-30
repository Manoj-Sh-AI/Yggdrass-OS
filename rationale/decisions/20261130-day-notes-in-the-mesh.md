# Day notes join the mesh; a pushed log leaves Today

Date: 2026-11-30. Decided by: Manoj ("the journals are not connected to other mesh of nodes";
"even if I push to brain this thing always sits on today").

## What

- A pushed Yggdras log is linked by free code like a journal: `about` the notes linked to
  the day's completed or decided tasks and events, their folders' hubs and that day's
  journal; [[mentions]] of note titles in its lines; the previous log `precedes` it.
- `scripts/relink_day_notes.py` adds the same links to journals and logs saved before
  this (links only, no text changed; dry run by default; safe to rerun).
- The log preview says `pushed` when the note is already in the Brain; the card then stays
  hidden. Delete is remembered on the phone for that day. Pushing twice is a no-op.

## Why

Principle 3 (obvious is free): these links come from records, not a model. They give
discovery (rung 6) day notes that touch the rest of the graph instead of islands.
