-- 200_opensplit_ledger: OpenSplit expense ledger, splits, settlements, comments, and recurring rules (OS1).
--
-- Context: projects
-- Epic: opensplit-core (OS1)
--
-- Design rules:
--   * Every tenant-owned table carries org_id TEXT NOT NULL (and optional project_id TEXT).
--   * All monetary values are stored as integer minor units (amount_cents, paid_cents, owed_cents)
--     paired with an ISO-4217 currency code.
--   * Idempotent: IF NOT EXISTS throughout for re-apply safety.

CREATE TABLE IF NOT EXISTS split_groups (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  project_id        TEXT,
  name              TEXT NOT NULL,
  type              TEXT NOT NULL DEFAULT 'other'
                      CHECK (type IN ('home', 'trip', 'couple', 'other')),
  icon              TEXT NOT NULL DEFAULT 'users',
  default_currency  TEXT NOT NULL DEFAULT 'USD',
  simplify_debts    INTEGER NOT NULL DEFAULT 1 CHECK (simplify_debts IN (0, 1)),
  invite_code       TEXT NOT NULL,
  created_by        TEXT NOT NULL,
  archived_at       TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_split_groups_org
  ON split_groups (org_id, created_at DESC, id DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_split_groups_invite_code
  ON split_groups (invite_code);

CREATE TABLE IF NOT EXISTS split_group_members (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  group_id          TEXT NOT NULL,
  user_id           TEXT NOT NULL,
  display_name      TEXT NOT NULL,
  email             TEXT,
  avatar_color      TEXT NOT NULL DEFAULT '#1CC29F',
  role              TEXT NOT NULL DEFAULT 'member'
                      CHECK (role IN ('admin', 'member')),
  joined_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_split_group_members_group_user
  ON split_group_members (group_id, user_id);

CREATE INDEX IF NOT EXISTS idx_split_group_members_org_user
  ON split_group_members (org_id, user_id);

CREATE TABLE IF NOT EXISTS split_expenses (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  group_id          TEXT,
  description       TEXT NOT NULL,
  category          TEXT NOT NULL DEFAULT 'general'
                      CHECK (category IN ('food', 'transport', 'lodging', 'utilities', 'entertainment', 'groceries', 'general')),
  currency          TEXT NOT NULL DEFAULT 'USD',
  amount_cents      INTEGER NOT NULL CHECK (amount_cents > 0),
  split_method      TEXT NOT NULL DEFAULT 'equal'
                      CHECK (split_method IN ('equal', 'exact', 'percentage', 'shares', 'itemized')),
  paid_by_user_id   TEXT NOT NULL,
  expense_date      TEXT NOT NULL,
  notes             TEXT,
  receipt_url       TEXT,
  recurring_rule_id TEXT,
  created_by        TEXT NOT NULL,
  deleted_at        TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_split_expenses_org_date
  ON split_expenses (org_id, expense_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_split_expenses_group
  ON split_expenses (org_id, group_id, expense_date DESC);

CREATE TABLE IF NOT EXISTS split_expense_payers (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  expense_id        TEXT NOT NULL,
  user_id           TEXT NOT NULL,
  paid_cents        INTEGER NOT NULL CHECK (paid_cents >= 0)
);

CREATE INDEX IF NOT EXISTS idx_split_expense_payers_expense
  ON split_expense_payers (expense_id);

CREATE TABLE IF NOT EXISTS split_expense_shares (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  expense_id        TEXT NOT NULL,
  user_id           TEXT NOT NULL,
  owed_cents        INTEGER NOT NULL CHECK (owed_cents >= 0),
  share_input       TEXT
);

CREATE INDEX IF NOT EXISTS idx_split_expense_shares_expense
  ON split_expense_shares (expense_id);

CREATE TABLE IF NOT EXISTS split_settlements (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  group_id          TEXT,
  from_user_id      TEXT NOT NULL,
  to_user_id        TEXT NOT NULL,
  currency          TEXT NOT NULL DEFAULT 'USD',
  amount_cents      INTEGER NOT NULL CHECK (amount_cents > 0),
  payment_method    TEXT NOT NULL DEFAULT 'cash'
                      CHECK (payment_method IN ('cash', 'upi', 'venmo', 'bank', 'other')),
  note              TEXT,
  settled_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_by        TEXT NOT NULL,
  deleted_at        TEXT
);

CREATE INDEX IF NOT EXISTS idx_split_settlements_org
  ON split_settlements (org_id, settled_at DESC);

CREATE INDEX IF NOT EXISTS idx_split_settlements_group
  ON split_settlements (org_id, group_id, settled_at DESC);

CREATE TABLE IF NOT EXISTS split_comments (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  expense_id        TEXT NOT NULL,
  author_user_id    TEXT NOT NULL,
  author_name       TEXT NOT NULL,
  body              TEXT NOT NULL,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_split_comments_expense
  ON split_comments (expense_id, created_at ASC);

CREATE TABLE IF NOT EXISTS split_recurring_rules (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  group_id          TEXT,
  description       TEXT NOT NULL,
  currency          TEXT NOT NULL DEFAULT 'USD',
  amount_cents      INTEGER NOT NULL CHECK (amount_cents > 0),
  template_json     TEXT NOT NULL,
  cadence           TEXT NOT NULL CHECK (cadence IN ('weekly', 'biweekly', 'monthly', 'yearly')),
  next_run_date     TEXT NOT NULL,
  active            INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_by        TEXT NOT NULL,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_split_recurring_org
  ON split_recurring_rules (org_id, active, next_run_date ASC);
