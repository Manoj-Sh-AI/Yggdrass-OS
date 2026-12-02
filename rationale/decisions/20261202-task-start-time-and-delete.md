# Task start time, permanent delete, keyboard and Today scrolling

Date: 2026-12-02. Asked by: Manoj ("the task doesn't have a start time option and no delete
button which deletes completely; the keypad hides what I type; Today scrolls weirdly").

## What

- **Start time.** The task form has Start date and Start time. They set the task's time
  block (the same blocks the calendar plans with), as long as the estimate. A task with a
  block rings 5 minutes before the block and 5 minutes after it ends; without one, the
  deadline rule (2026-11-30) stays.
- **Delete task.** Task details has Delete task. It asks first, then removes the task and
  everything that exists only for it: blocks, timer sessions, history, links, reminders,
  outcomes and pending calls. Subtasks stay, without a parent. A routine's day is refused;
  skip it instead, or it comes back with the routine.
- **Keyboard.** Android 15+ draws apps edge to edge, so the window no longer shrinks for the
  keyboard. The app now pads itself on Android too, the tab bar hides while typing, and
  sheets pad themselves and scroll the field being typed into above the keyboard.
- **Today.** The Now card, the Yggdras log and Capture scroll with the list. Before, they
  were fixed above it and left the list a thin strip to scroll in.

## Why delete goes through a function

The application role is least-privilege: it cannot delete history, outcomes or timer
sessions. Granting it those deletes would let any bug wipe records. Instead migration 049
adds `app.delete_task(uuid)`, a SECURITY DEFINER function that does only this one job; the
role may call it and still cannot delete those tables directly.
