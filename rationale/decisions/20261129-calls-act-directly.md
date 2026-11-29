# Reminder calls act directly, and what is said on them goes into the journal

Date: 2026-11-29. Decided by Manoj ("these voice inputs should translate into direct crud
operations both before and after task ... any inputs which I give to him should get added
into the daily journal and should reflect on the graph view"), recorded by Claude.

## Decisions

1. **"Start it" starts a timer**, for events too. An event's work is a task linked to the
   event (`event_task_links`), created on the first start and reused after; starting it
   opens an execution session. Another running task is paused first (Yggdras says which).
   Before: an event's "yes" only noted the answer and returned `started: false`, which the
   model reported as "the system didn't respond".
2. **On the call, saved at once**: start, remove (read back first, as before), done / not
   done (`finish_item`: completes the linked task, or pauses its timer), move
   (`move_item`), and journal lines (`add_to_journal`). The end-of-event question is now
   "Did you get it done? Anything to note for your journal?".
3. **The day's journal note** (`journal-YYYY-MM-DD`, folder Journal) gets one line per thing
   decided or told on a call, through the Brain's own writes, so it shows in Notes and on
   the graph. This amends principle 4 ("nothing enters the brain without approval") for
   calls: Manoj's own spoken words on a call he answered are the approval. Model-drafted
   notes (chat) still go through a card.
4. **The calendar counts only Manoj's own answers** (voice or calendar) as done / not
   done. The automatic `slot_end` / `after_retries` outcomes (rules of 2026-11-20) stay in
   the record but no longer hide a past item's yellow "waiting for your answer".
