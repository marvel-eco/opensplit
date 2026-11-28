-- 230_opensplit_expense_history: who changed what on an expense.
--
-- Context: projects
-- Epic: opensplit-core
--
-- Shared money needs an audit trail: every PATCH to an expense that changes
-- something writes one row with the field-level diff as JSON. Idempotent.

CREATE TABLE IF NOT EXISTS split_expense_history (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  expense_id        TEXT NOT NULL,
  actor_user_id     TEXT NOT NULL,
  actor_name        TEXT NOT NULL,
  changes_json      TEXT NOT NULL,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_split_expense_history_expense
  ON split_expense_history (expense_id, created_at ASC);
