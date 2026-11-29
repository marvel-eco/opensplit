-- 300_opensplit_events: events inside a group (a party, a trip day) that tag expenses.
--
-- Context: projects
-- Epic: opensplit-core
--
-- An event is a label: an expense belongs to at most one event, through
-- split_expenses.event_id. Balances and settle-up stay group-wide.
-- Deleting an event clears event_id on its expenses; no money is removed.
-- Numbered 270 to stay clear of the identity migrations (250, 260) in flight.

CREATE TABLE IF NOT EXISTS split_events (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  project_id        TEXT,
  group_id          TEXT NOT NULL,
  name              TEXT NOT NULL,
  emoji             TEXT NOT NULL DEFAULT '🎉',
  start_date        TEXT NOT NULL,
  end_date          TEXT,
  notes             TEXT,
  created_by        TEXT NOT NULL,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_split_events_group
  ON split_events (org_id, group_id, start_date DESC);

ALTER TABLE split_expenses ADD COLUMN event_id TEXT;

CREATE INDEX IF NOT EXISTS idx_split_expenses_event
  ON split_expenses (org_id, event_id);
