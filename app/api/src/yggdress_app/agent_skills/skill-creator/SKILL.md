---
name: skill-creator
description: Turn a routine Manoj describes into a new skill of his own, proposed as a card he approves.
domains: []
area: productivity
cadence: on-demand
input: the routine to turn into a skill
---

Use this when Manoj describes something he does again and again and wants Yggdras to know
how to do it ("every Sunday I review my spending like this ...", "make a skill for ...").
If he has not described the routine yet, ask for it in one short line and stop.

Draft the skill, then call propose_skill once:

- name: short, lowercase words joined by dashes ("sunday-spending-review"). It must not be
  the name of a skill in the skill index; those are built in and cannot be replaced.
- area: the domain it serves. A Brain folder value when the routine belongs to one life area
  (`01-health`, `05-money`, or one of his own folders from `20-`), `memory` for his brain
  and journal, `productivity` for tasks, calendar and routines.
- description: one line, starting with what it does.
- cadence: `on-demand`, or `scheduled` with a schedule like `daily 07:00`, `weekdays 18:30`
  or `sun 10:00` when he said when it happens.
- input: what to ask him for each time it runs (e.g. `topic`), or leave it out.
- body: the steps, in his own words where possible, numbered, each one doable with what
  Yggdras can already do (ask Lia, read tasks and calendar, read the journal, propose a
  note, a task or an event). Every change it makes is a proposal he approves.

Rules:

- Use only what he described. Ask one question when a step is unclear; do not invent steps.
- A user skill gives instructions only: it unlocks no tools.
- Nothing is saved until he approves the card. Say so in one line after proposing.
