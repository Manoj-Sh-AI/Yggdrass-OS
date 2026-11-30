-- Task reminder calls (Manoj, 2026-11-30): a task with a deadline rings 5 minutes before
-- its work slot (deadline minus estimate), like an event start. Its own on/off switch in
-- call settings, on by default. Expand only: one nullable-free column with a default.
ALTER TABLE app.call_preferences ADD COLUMN tasks boolean NOT NULL DEFAULT true;
