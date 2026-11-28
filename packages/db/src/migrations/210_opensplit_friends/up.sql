-- 210_opensplit_friends: standalone friends for OpenSplit (no shared group needed).
--
-- Context: projects
-- Epic: opensplit-core
--
-- Splitwise lets you add a friend directly and split 1:1 expenses with them.
-- Group members already give a user_id per person; a friend row gives a
-- person a user_id without a group. Idempotent: IF NOT EXISTS throughout.

CREATE TABLE IF NOT EXISTS split_friends (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  user_id           TEXT NOT NULL,
  display_name      TEXT NOT NULL,
  email             TEXT,
  avatar_color      TEXT NOT NULL DEFAULT '#1CC29F',
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_split_friends_org_user
  ON split_friends (org_id, user_id);
