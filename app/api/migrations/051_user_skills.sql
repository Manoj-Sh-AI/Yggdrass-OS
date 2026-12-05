-- User skills (Manoj, 2026-12-05; rationale/decisions/20261205-agentic-os-skills.md):
-- routines Manoj turns into skills in chat. Yggdras proposes one through skill-creator; a row
-- lands here only when he approves the card. Built-in skills stay files (SKILL.md); the
-- registry merges both and a file name wins on a clash. Add-only for the application role.
-- Expand only: one new table and one nullable column, nothing dropped or renamed.
CREATE TABLE app.user_skills (
 name text PRIMARY KEY CHECK(name ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
 -- The domain: a Brain folder value (01-health, 20-...) or a system domain.
 area text NOT NULL CHECK(area ~ '^(memory|productivity|[0-9]{2}-[a-z0-9-]+)$'),
 description text NOT NULL CHECK(length(description) BETWEEN 1 AND 300 AND position(E'\n' IN description) = 0),
 cadence text NOT NULL DEFAULT 'on-demand' CHECK(cadence IN ('on-demand','scheduled')),
 schedule text CHECK(schedule IS NULL OR length(schedule) BETWEEN 1 AND 60),
 input text CHECK(input IS NULL OR length(input) BETWEEN 1 AND 120),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 20000),
 enabled boolean NOT NULL DEFAULT true,
 version integer NOT NULL DEFAULT 1 CHECK(version > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((cadence = 'scheduled') = (schedule IS NOT NULL))
);

-- The skill Manoj picked for a chat message ("/" in the composer, or a skill on the Skills
-- page). Empty for every earlier message and for any message sent without a skill.
ALTER TABLE app.chat_messages ADD COLUMN skill text CHECK(skill IS NULL OR skill ~ '^[a-z0-9][a-z0-9-]{0,63}$');
