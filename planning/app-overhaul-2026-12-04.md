# App overhaul (Manoj, 2026-12-04)

The brief, restated as a senior engineer would hand it over: every item has what done looks
like and how it is checked. Order is by harm first (things that are broken), then speed, then
look. Each task is finished, tested, checked on the phone with a screenshot, and committed
before the next starts. Everything is tested locally first; deploy happens once, at the end.

Research behind the design choices: `reports/Yggdras app redesign patterns.md` (and the
earlier `reports/App design skills and aesthetics.md`).

## A. Broken behaviour

1. **Silent phone stays silent.** When ring volume is 0 (or the phone is on vibrate) a call
   vibrates only; on silent / Do Not Disturb it neither rings nor vibrates. Today the call
   channel plays the ringtone at its own volume. Done: tested with volume 0, vibrate and
   normal on the phone.
2. **Start and Remove work on an incoming call.** The buttons on a call about an event or
   task do nothing today. Find why, fix, add a test. Done: tapping Start starts the timer,
   Remove asks and removes, both visible on the phone and in the data.
3. **The caller is always Yggdras.** Nowhere on a call (notification, call screen, Calls
   page, history) shows a worker or room name. Done: screenshots of each.
4. **Closed-app call screen.** The screen shown over the lock screen when the app is off is
   rebuilt: who is calling (Yggdras), what about (title and time), Answer / Decline, and a
   quiet Start / Remove for item calls. Done: screenshot with the app closed.

## B. Speed

5. **Load once, keep it.** Tasks, calendar, notes, folders, graph and chat history are
   fetched when the app starts, kept in memory and on the phone, shown at once on every tab
   switch, and refreshed quietly in the background (on app foreground, after a change, and
   when stale). No spinner on a tab you already opened. Done: tab switches show content
   with no loading state; a change made on one tab shows on the others.

## C. Screens

6. **Graph fills the screen.** The graph canvas runs from under the header to the top of the
   tab bar; details, legend and filters move into a sheet underneath that the user drags up.
7. **Done is newest first.** Completed tasks and past events sort by when they were finished
   (latest on top), with day headings.
8. **Colours by kind.** Each kind of item (event, task, routine, focus block, deadline, call)
   and each folder has a colour from the token layer, shown as the row's stripe and dot, with
   the kind also named in text (never colour alone). New hues go through Manoj (token rule).
9. **New task / new event, rebuilt.** A quick-add sheet: one line that understands plain
   language ("swim tomorrow 7am for 45 min #health"), chips for date, start time, duration,
   deadline, folder and priority, native date and time pickers instead of typed dates, the
   Save button always above the keyboard, and "More" for goal/details. Same for events.
10. **Chat, like the assistant apps.** Tapping Chat opens a new conversation ready to type.
    A button on the left opens a drawer: New chat, search, recent chats by day, then Memory,
    Connectors, Plugins and Skills (with Deep research), and settings. The composer has a
    "+" for files and tools.
11. **Calls page, rebuilt.** Top: one big Call Yggdras button. Then upcoming scheduled calls
    (what and when), recent calls with their outcome (answered, missed, what was decided),
    Call back on missed ones. Settings move behind a gear: ring on this phone, which items
    ring, vibrate-only option.
12. **Remove Background jobs** from the More menu (it stays a backend tool).

## D. Gaps the brief did not name (filled)

13. Loading skeletons instead of spinners where data is not yet cached; clear empty states.
14. Pull to refresh on lists.
15. Haptic tick on completing a task and on call buttons.
16. Accessibility: touch targets ≥ 48 dp, labels on icon buttons, contrast on the scenery.
17. An offline / server-unreachable banner instead of silent failures.
18. Error states that say what to do (retry), never raw codes.
19. Notes: same caching; opening a note is instant from cache.
20. Consistent screen headers and spacing across tabs (one header component).

## E. Finish

21. Full test suites (API, phone), lint, typecheck; phone walkthrough of every tab with
    screenshots; one PR per area or one batch PR as Manoj prefers; migrations applied before
    merge; deploy; install; final screenshots.

## Rules that still hold

- Token layer is closed: no new raw colours or values without Manoj (AGENTS.md).
- Nothing enters the brain without approval; no paid runs; private data stays private.
- Never force-stop the app when testing pushes; never press Back on the phone.
