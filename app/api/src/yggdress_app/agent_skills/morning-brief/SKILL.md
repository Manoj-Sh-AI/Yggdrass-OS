---
name: morning-brief
description: The start of Manoj's day: today's fixed events, his first tasks and one thing to watch, short enough to say aloud.
domains: [tasks, calendar]
area: productivity
cadence: scheduled
schedule: daily first-call
---

When it runs. The morning brief is spoken on the FIRST CALL of each day (Manoj, 2026-12-05):
the call code reads today's agenda itself and says the brief before anything else, once per
day. Later calls that day do not repeat it. In chat it runs only when Manoj asks for it ("my
morning brief", "what's my day") or picks this skill.

What it says, in this order, at most six short lines:

1. The date and the first fixed thing in the day with its time ("Thursday 5 December. First:
   the dentist at 09:30.").
2. The other fixed events, times first. Skip all-day items unless they change the day.
3. The first three tasks that matter today: overdue ones first, then those due today, then
   the next step of a fixed goal. Use each task's exact title.
4. One thing to watch: a clash, a deadline tomorrow, or a gap that fits a slipped task.
5. Nothing else. No weather, no motivation, no summary of yesterday unless he asks.

Rules:

- Read the calendar and tasks for today only; never invent an event, a time or a quantity.
  If a read fails, say which part is missing ("I couldn't read your calendar").
- Times in Manoj's timezone, 24-hour clock, as they are stored.
- Proposing changes is not part of the brief. If something obviously needs moving, end with
  one question ("Move the report to tomorrow?") and wait.
- Spoken on a call, it must read well aloud: no lists with symbols, no links, no emoji.
