-- Skill revisions (Manoj, 2026-12-05; rationale/decisions/20261205-skill-improvement-loop.md):
-- the weekly improvement loop proposes a small change to one skill's instructions as a
-- `skill.improve` card; a row lands here only when Manoj approves that card. The registry uses
-- the newest row's body for the skill and shows every row's lesson as its EXPERIENCE.
-- Add-only for the application role. Expand only: one new table, one nullable column, and the
-- agent-run source check widened to the improvement cycle (every existing row still passes).
CREATE TABLE app.skill_revisions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 skill text NOT NULL CHECK(skill ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 20000),
 lesson text NOT NULL CHECK(length(lesson) BETWEEN 1 AND 300 AND position(E'\n' IN lesson) = 0),
 -- flagged run ids, the diff, the old-vs-new comparison and the cycle's cost. Never request text.
 evidence jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(evidence) = 'object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX skill_revisions_skill ON app.skill_revisions(skill, id);

-- A skill.improve card hangs on an agent run (app.agent_proposals.run_id). The weekly cycle is
-- that run's source, as a chat request, a note event or a handoff is for the others.
ALTER TABLE app.agent_runs ADD COLUMN skill_cycle uuid;
ALTER TABLE app.agent_runs DROP CONSTRAINT agent_runs_check;
ALTER TABLE app.agent_runs ADD CONSTRAINT agent_runs_source
 CHECK(num_nonnulls(chat_request_id, note_event_id, handoff_id, skill_cycle) = 1);
