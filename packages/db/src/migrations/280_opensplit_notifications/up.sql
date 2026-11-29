-- 280_opensplit_notifications: in-app notifications for SplitEco.
--
-- Context: projects
-- Epic: opensplit-core
--
-- A notification belongs to one recipient user (a real account id), not to an
-- org: a person's groups can live in other people's orgs and their inbox shows
-- everything. org_id records where the event happened. Kept 90 days (pruned
-- in code). Preferences are per user; a missing row means everything is on.
-- Idempotent.

CREATE TABLE IF NOT EXISTS split_notifications (
  id                  TEXT PRIMARY KEY,
  recipient_user_id   TEXT NOT NULL,
  org_id              TEXT NOT NULL,
  type                TEXT NOT NULL,
  title               TEXT NOT NULL,
  body                TEXT NOT NULL,
  group_id            TEXT,
  group_name          TEXT,
  expense_id          TEXT,
  settlement_id       TEXT,
  actor_user_id       TEXT,
  actor_name          TEXT,
  amount_cents        INTEGER,
  currency            TEXT,
  created_at          TEXT NOT NULL,
  read_at             TEXT
);

CREATE INDEX IF NOT EXISTS idx_split_notifications_recipient
  ON split_notifications (recipient_user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_split_notifications_created
  ON split_notifications (created_at);

CREATE TABLE IF NOT EXISTS split_notification_preferences (
  user_id             TEXT PRIMARY KEY,
  disabled_types      TEXT NOT NULL DEFAULT '[]',
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
