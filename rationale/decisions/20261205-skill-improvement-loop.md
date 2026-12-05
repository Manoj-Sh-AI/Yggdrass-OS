# Skills that improve themselves, with approval (Phase 5)

Date: 2026-12-05
Status: accepted (Manoj's decisions of 2026-12-05). Builds on 20261205-agentic-os-skills.md.

## Context

Skills are instructions Yggdras loads for a kind of task. Some of them will be wrong in
small ways that show up again and again in real runs: the checker stops the run, it errors,
Manoj rejects a card and writes a correction, or the run costs far more than usual. The
Harness² idea is a loop that notices this and proposes a better skill. We take the idea, not
its code, and keep Yggdras's principles: obvious is free, significant is paid (3), nothing
enters without approval (4), measure, don't guess (6), and evals stay out of reach (D30).

## Decision (Manoj, 2026-12-05)

1. **Flag (free, deterministic).** Scan the last 7 days of `app.yggdras_runs` and
   `app.yggdras_feedback`. A run is flagged, for each skill it used, when the checker stopped
   it, it errored, a card from it was rejected with a correction, or its cost or step count is
   more than 3× that skill's median in the window. No model is called.
2. **Propose (paid, rare).** A skill with **3 or more flagged runs** and no open proposal gets
   one editor call (the router's cheapest model) that drafts a minimal change to its
   instructions, citing the flagged run ids. A change of more than 30 changed lines is refused.
3. **Probe (paid).** Only the flagged real runs are replayed, each twice (old and new
   instructions), with writes impossible: cards are collected, never executed or shown, and
   the replay is not recorded as a run. Never the held-out eval, never eval files. Outcomes are
   compared deterministically: checker stopped, error, steps, cost.
4. **Budget.** **$0.50 per weekly cycle**, a hard stop: spend is counted from the recorded
   usage of each model call, and a call that could cross the cap is not made.
5. **Approve.** The result is a `skill.improve` card (the existing proposal flow: the phone's
   Reviews, `/v1/application/agents/reviews`) with the diff, the comparison and the cost. Only
   on approval is a row written to `app.skill_revisions` (migration 052): the improved body
   and a one-line lesson. The registry uses the newest revision's body for that skill and
   shows the lessons as its EXPERIENCE (file skills and user skills alike).
6. **Schedule.** Once a week from the existing routine scheduler, plus a manual trigger
   (`POST /v1/yggdras/skills/improve`, session auth, laptop only like every `/v1/yggdras` write).
   The cycle's cost and outcome are logged; request text never is.

## Choices made while building (the simplest option consistent with the above)

- **Storage is add-only** (`SELECT, INSERT` for the application role), like `user_skills`.
  A revision is never edited; a newer one supersedes it.
- **The card rides on an agent run.** `agent_proposals.run_id` needs an `agent_runs` row, and
  a run must name exactly one source. Migration 052 adds a nullable `skill_cycle` column and
  widens that check to four sources. Every existing row still passes (expand only).
- **A reviewed file wins over a stale revision.** Each revision records the SHA-256 of the
  reviewed body (file or user-skill row) it started from. If a pull request later changes the
  file, the old revisions stop applying, so a revision can never silently shadow reviewed code.
- **The cycle is logged in `app.scheduled_jobs`** (kind `skill-improve`, outcome and spend in
  the row): the weekly key `skill-improve:<ISO week>` makes the automatic cycle run once a
  week across restarts, and the week's spend (all cycles, manual included) is summed from
  those rows for the cap. No new table.
- **Flagged runs are counted once.** Runs older than the skill's last decided `skill.improve`
  card do not count again, so a rejected proposal is not redrafted from the same evidence.

## Alternatives considered

- A proposal table of its own with a state column: a second table and a second approval path.
  The existing proposal flow already gives idempotent approval and the phone card.
- Replaying the held-out eval to judge a change: refused (principle 6, D30).
- Letting the loop write skill files: refused (principle 4, and files are reviewed code).

## Tradeoffs

Cost and reliability over speed: at most $0.50 a week, and a change lands only after Manoj
reads the diff. A probe on 3–5 replays is evidence, not proof; the comparison says what it
saw and nothing more. Revisions cannot be undone from the app yet (add-only); a later,
better revision or a file change supersedes them.
