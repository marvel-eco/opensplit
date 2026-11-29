-- 290_opensplit_bills: saved scans ("bills") for SplitEco.
--
-- Context: projects
-- Epic: opensplit-core
--
-- A bill belongs to the person who scanned it (owner_user_id), not to an org:
-- a person's bills follow them across orgs, like notifications. org_id records
-- where it was saved. scan is the ScanResult JSON; image the photo as a base64
-- data URL (capped at 2 MB decoded in code). A bill is `pending` until linked
-- to an expense (expense_id, in expense_org_id), then `used`. Idempotent.

CREATE TABLE IF NOT EXISTS split_bills (
  id              TEXT PRIMARY KEY,
  owner_user_id   TEXT NOT NULL,
  org_id          TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('receipt', 'odometer', 'other')),
  scan            TEXT NOT NULL,
  image           TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'used')),
  expense_id      TEXT,
  expense_org_id  TEXT,
  created_at      TEXT NOT NULL,
  used_at         TEXT
);

CREATE INDEX IF NOT EXISTS idx_split_bills_owner
  ON split_bills (owner_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_split_bills_expense
  ON split_bills (expense_org_id, expense_id);
