-- 220_opensplit_settlement_comments: comments on recorded payments (settle-ups).
--
-- Context: projects
-- Epic: opensplit-core
--
-- split_comments.expense_id is NOT NULL, so payment comments get their own
-- table rather than loosening that rule. Idempotent: IF NOT EXISTS throughout.

CREATE TABLE IF NOT EXISTS split_settlement_comments (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  settlement_id     TEXT NOT NULL,
  author_user_id    TEXT NOT NULL,
  author_name       TEXT NOT NULL,
  body              TEXT NOT NULL,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_split_settlement_comments_settlement
  ON split_settlement_comments (settlement_id, created_at ASC);
