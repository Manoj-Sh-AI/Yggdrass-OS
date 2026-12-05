# Domains and dynamic skills (Phase 2)

Date: 2026-12-05
Status: accepted (plan approved by Manoj 2026-12-05). Amends connector-skill-catalogs.md
for user skills only.

## Context

connector-skill-catalogs.md made skills reviewed code: SKILL.md files that change through
pull requests, read-only on every page. Phase 2 wants Manoj to turn a routine he describes
in chat into a skill of his own without a pull request, and to see skills grouped by the
life area (domain) they serve.

## Decision

- **Domains are the folder list.** The Brain's folders (life areas 01–08 and his own from
  20) are the domains, each with its folder colour, so a new folder is a new domain. Two
  system domains always exist: `memory` (brain, journal) and `productivity` (tasks,
  calendar, routines).
- **Skill frontmatter** gains `area` (the domain), `cadence: on-demand | scheduled`, an
  optional `schedule` (only when scheduled) and an optional `input` (what to ask for). The
  existing `domains` field stays the tool gate. The scanner validates all of it.
- **Built-in skills stay files** and still change through pull requests (unchanged).
- **User skills are rows** in `app.user_skills` (migration 051). Yggdras drafts one with
  the skill-creator skill as a `skill.create` card; the row is written only when Manoj
  approves the card (principle 4). The application role may only SELECT and INSERT:
  nothing it does changes or removes a skill.
- **The registry merges files and rows; a file name wins on a clash**, so a user skill
  can never shadow or replace reviewed code.
- **A chat message may name a skill** (`app.chat_messages.skill`, nullable): the phone's
  "/" list or a tap on the Skills page sets it, and the chat worker hands that skill's
  instructions to Yggdras before anything else. Messages without one behave as before.

## Alternatives considered

- User skills as files written by the app: no review, no audit, and a write path into the
  code folder. Refused.
- A skill only as a "/name" prefix in the message text: no schema change, but the choice
  would be guessed from free text. A nullable column is explicit and costs one migration.

## Tradeoffs

Simplicity and safety over flexibility: a user skill unlocks no tools (its row has no
`domains`; only reviewed files open the tool gate), it is instructions only, it cannot be edited or deleted from the app yet (add-only), and a scheduled
user skill shows its cadence but is not run by a scheduler in this phase.

## Consequences

New skills need no pull request, but each one costs Manoj one approval. Editing or
disabling a user skill needs a later decision (and a grant for UPDATE).
