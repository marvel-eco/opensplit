-- 240_opensplit_payment_handles: where to send money to a person (UPI ID).
--
-- Context: projects
-- Epic: opensplit-core
--
-- Keyed by the person's user_id inside the org, so it works for real users
-- and for placeholder people (friends, imported names). Idempotent.

CREATE TABLE IF NOT EXISTS split_payment_handles (
  org_id            TEXT NOT NULL,
  user_id           TEXT NOT NULL,
  upi_id            TEXT NOT NULL,
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (org_id, user_id)
);
