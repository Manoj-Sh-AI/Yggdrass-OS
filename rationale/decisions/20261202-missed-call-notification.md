# Missed-call notification with Call Back and Later

Date: 2026-12-02. Decided by: Manoj.

## What

- A missed Yggdras call leaves one notification: "You missed a call with Yggdras", then
  "2 missed calls with Yggdras" (and so on) as more are missed. Two buttons: **Call Back**
  (left) and **Later** (right). It never says what the call was about.
- **Call Back** starts a call that opens with the newest missed reminder that still matters
  (last 12 hours, not already answered by voice); up to two more follow, 90 seconds apart,
  while he stays on that call, and are dropped once he hangs up.
- **Later** hides the notification and shows it again after three hours, as a normal
  notification, not a ring.
- The count clears when he calls back or answers a call.

## Why

Missed calls were invisible once the ringing stopped. "Talk about what I missed" reuses
the prepared reminder briefings, so calling back is as fast as answering.

## Choices made in code

- The phone counts missed calls itself (from the existing "missed" push), so a call missed
  twice by the same push is counted once.
- Later uses an Android alarm on the phone; the server is not involved.
