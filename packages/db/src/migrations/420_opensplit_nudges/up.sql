-- 420_opensplit_nudges: the weekly settle-up nudge (AU-3).
--
-- Context: projects
-- Epic: automations
--
-- split_nudges: one row per person the daily job has looked at.
-- last_nudged_at: when they were last sent a settle-up nudge; the next one is
-- at least 7 days later. NULL means never.
-- last_checked_at: when the job last worked out their balance, nudged or not.
-- The job takes the people checked longest ago first, 500 a run, so everyone
-- gets a turn however many people there are.

CREATE TABLE IF NOT EXISTS split_nudges (
  user_id         TEXT PRIMARY KEY,
  last_nudged_at  TEXT,
  last_checked_at TEXT
);

-- The job looks people up in ways nothing did before: the groups one person is
-- in (across orgs), the payments in one group, and one person's latest
-- payment. Home's balances use the first two as well.
CREATE INDEX IF NOT EXISTS idx_split_group_members_user
  ON split_group_members (user_id, group_id);

CREATE INDEX IF NOT EXISTS idx_split_settlements_group_only
  ON split_settlements (group_id);

CREATE INDEX IF NOT EXISTS idx_split_settlements_from
  ON split_settlements (from_user_id, settled_at);
