-- Round-trip-stable skill checks (2026-12-05). 051 and 052 wrote
-- `length(x) BETWEEN 1 AND 300 AND position(E'\n' IN x) = 0` as one CHECK. Postgres prints
-- that with nested parentheses that a restore flattens, so every backup's verification
-- restore saw a different schema and refused the backup. Same rules, split in two checks
-- whose printed form survives a dump and restore. No data changes; both tables only hold
-- rows that already pass these exact rules.
ALTER TABLE app.user_skills DROP CONSTRAINT user_skills_description_check;
ALTER TABLE app.user_skills ADD CONSTRAINT user_skills_description_length
 CHECK(length(description) BETWEEN 1 AND 300);
ALTER TABLE app.user_skills ADD CONSTRAINT user_skills_description_one_line
 CHECK(position(E'\n' IN description) = 0);

ALTER TABLE app.skill_revisions DROP CONSTRAINT skill_revisions_lesson_check;
ALTER TABLE app.skill_revisions ADD CONSTRAINT skill_revisions_lesson_length
 CHECK(length(lesson) BETWEEN 1 AND 300);
ALTER TABLE app.skill_revisions ADD CONSTRAINT skill_revisions_lesson_one_line
 CHECK(position(E'\n' IN lesson) = 0);
