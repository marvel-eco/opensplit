-- 400_opensplit_bill_limits: a daily scan limit and expiring unsplit bills (RS-5).
--
-- Context: projects
-- Epic: opensplit-receipt-storage
--
-- split_scan_counts: how many AI scans a person made on one UTC day. One row
-- per person; a new day overwrites it. The limit is 100 a day.
--
-- split_bill_settings: per-person bill settings. No row means the defaults:
-- unsplit bills expire after 90 days (expire_pending = 1).
--
-- split_bills.pending_since: when a bill last became unsplit (unlinked from
-- an expense, or handed back when its expense was deleted). NULL means it has
-- been unsplit since created_at. Expiry counts from here.
-- split_bills.expiry_warned_at: when its owner was told it will be deleted.
-- A bill is only deleted 7 days or more after this.

CREATE TABLE IF NOT EXISTS split_scan_counts (
  user_id TEXT PRIMARY KEY,
  day     TEXT NOT NULL,
  scans   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS split_bill_settings (
  user_id        TEXT PRIMARY KEY,
  expire_pending INTEGER NOT NULL DEFAULT 1,
  updated_at     TEXT NOT NULL
);

ALTER TABLE split_bills ADD COLUMN pending_since TEXT;
ALTER TABLE split_bills ADD COLUMN expiry_warned_at TEXT;

CREATE INDEX IF NOT EXISTS idx_split_bills_status_created
  ON split_bills (status, created_at);
