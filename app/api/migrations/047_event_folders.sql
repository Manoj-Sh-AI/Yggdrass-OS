-- 047: a folder on calendar events (Manoj, 2026-11-29: items take their folder's colour).
-- Expand only: one nullable column; existing events stay without a folder (shown as Cross).
ALTER TABLE app.calendar_events ADD COLUMN IF NOT EXISTS area text
  CHECK (area IS NULL OR area ~ '^(cross|[0-9]{2}-[a-z0-9-]+)$');
