# Design pass 2: tasks, Today, Apple-consistent pages, chat cards, daily logs

Date: 2026-11-29. Asked by Manoj; plan by Claude, waiting for his approval.
Evidence: `planning/design-research-2026-11-29.md` (design research report) and the
task-manager research notes (`research_notes/App design skills and aesthetics/task_manager_design.md`).

Rule for every phase: build and test locally on the phone first; send screenshots;
**nothing is merged until Manoj says so.**

## Phase 0: waiting on you
- PR #84 (shared tokens, new call screen with Start/Remove): screenshots sent; merge only on
  your word.

## Phase 1: Tasks screen, the Things/Todoist way (Apple-quality)
Why it looked empty: Tasks lists only tasks, by status (To do / In progress / Completed);
the six test items are calendar events, which never appear there.
- Views at the top: **Today**, **Upcoming**, **Inbox** (no date), **Done**.
- Today and Upcoming show that day's **calendar events too**, read-only, marked as events
  (time + calendar icon), so everything you must do is in one list.
- Row: round checkbox (48dp hit area), title, one line of detail (due/estimate/progress);
  tap opens the task; swipe right completes, swipe left reschedules.
- Quick add at the bottom (one line, Return saves and keeps it open); overdue section on Today.
- Calm completion: the row ticks, fades, moves to Done; Undo in a small toast.
- From the research (Things 3, Reminders, Todoist, Structured; sizes and timings are
  proposals, no app publishes them):
  - **Today** = Overdue (with "Move to today") → schedule (events and timed tasks in time
    order, a "now" line, past items dimmed) → untimed tasks.
  - **Upcoming** = one header per day for 7 days, then by week, then by month.
  - **Task row**: 48dp target, 22dp circle (priority = circle colour), title, one 12px detail
    line with icons; in progress shows a partial ring and "25 min left".
  - **Event row**: no checkbox; a calendar icon in the same slot, time range, dims when past,
    can't be swiped; screen reader says "Event, …". Three cues, no new colour.
  - Completing: tick → fade → leaves after ~2 s with Undo (existing 150/200/250ms durations).
  - Delete lives in the task sheet, not in a swipe.

## Phase 2: Today says what each item is
- Each agenda row shows its **kind** with an icon and a word: Event (calendar icon, time
  range), Task (checkbox, due/estimate), Routine (repeat icon). Colour is never the only cue.
- "Now / Next": the current item and time remaining at the top (time awareness, ADHD research).

## Phase 3: Apple-calm, consistent pages (phone)
One set of building blocks used by every screen: page header, section, list row, button
(primary / secondary / quiet), chip, empty state, sheet. All values from `tokens.ts`.
Applied to Today, Tasks, Calendar, Chat, More, Calls, Settings. Checks per screen: 48dp
targets, contrast, one primary action, sentence case, no raw colours, empty and error states.

## Phase 4: Notes: two log folders, and Markdown always lands in the brain
- Folders **Yggdras log** and **Journal** (the free-folder feature).
- **Import .md** in Notes: pick a file, it is checked against the note template, previewed,
  and filed into the brain; the graph and Lia's maps update in the same write.
- Every note Yggdras writes (conversation summaries, daily logs) goes into the brain, never
  only as a loose file, and only after your approval (principle 4).

## Phase 5: Chat cards on the phone
Today the server already turns risky actions into cards (approve / dismiss), but the phone's
chat never shows them; the cards live in a separate web panel.
- Cards appear inline in the phone chat with plain verbs.
- **"Save this conversation to my brain"** (only when you ask): Yggdras compresses the chat
  into a note in the current template, with links to existing notes, then shows a card with
  the note: **Push to second brain** / **Delete**.
- **Tasks, Calendar, Notes changes asked in chat** (only when you ask explicitly): a card
  shows exactly what will change: **Do it** / **Cancel**.

## Phase 6: Daily logs
- **Yggdras log**: at the end of each day, a short note of what Yggdras did (calls, what you
  started or removed, changes you approved, problems), built by code from the day's records
  (no model call). It arrives as a card: Push to brain / Delete.
- **Journal**: say "add to my journal" in chat; Yggdras drafts the entry; card: Push / Delete.

## Order and checkpoints
1 → 2 → 3 first (what you see every day), then 4 → 5 → 6. Screenshots for your review at the
end of each phase; you decide what merges.
