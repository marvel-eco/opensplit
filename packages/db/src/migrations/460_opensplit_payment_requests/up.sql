-- 460_opensplit_payment_requests: ask someone with no account to pay (PQ-1).
--
-- Context: projects
-- Epic: payment-requests
--
-- split_payment_requests: one row per card you share with a person who hasn't
-- joined. kind 'ask': they owe you. kind 'sent': you say you sent them money.
-- code: the secret in the link (128 random bits). It opens a page that shows
-- only what is between the two, and can't be used to claim the person.
-- org_id: the home org of the person who asked, where the balance is read.
-- state: sent, opened, said_paid ('ask' only), confirmed, cancelled.
-- said_cents: what they say they paid. settlement_id: the payment recorded
-- when the person who got the money confirmed.
-- It is looked up by code from outside any org, and moves to an account when
-- the person joins, so it leads with neither org_id nor project_id.

CREATE TABLE IF NOT EXISTS split_payment_requests (
  id              TEXT PRIMARY KEY,
  code            TEXT NOT NULL UNIQUE,
  org_id          TEXT NOT NULL,
  created_by      TEXT NOT NULL,
  person_user_id  TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('ask', 'sent')),
  currency        TEXT NOT NULL,
  amount_cents    INTEGER NOT NULL CHECK (amount_cents > 0),
  whole_cents     INTEGER NOT NULL,   -- the whole balance when it was shared
  state           TEXT NOT NULL DEFAULT 'sent'
                  CHECK (state IN ('sent', 'opened', 'said_paid', 'confirmed', 'cancelled')),
  said_cents      INTEGER,
  settlement_id   TEXT,
  created_at      TEXT NOT NULL,
  shared_at       TEXT NOT NULL,      -- last shared; the link works for 60 days from here
  opened_at       TEXT,
  said_at         TEXT,
  not_yet_at      TEXT,               -- the person who should have got the money said it hasn't come
  closed_at       TEXT
);

-- One open request per pair and currency: sharing again reuses its link.
CREATE UNIQUE INDEX IF NOT EXISTS idx_split_payment_requests_open
  ON split_payment_requests (created_by, person_user_id, currency)
  WHERE state IN ('sent', 'opened', 'said_paid');

-- Joining moves a person's requests.
CREATE INDEX IF NOT EXISTS idx_split_payment_requests_person
  ON split_payment_requests (person_user_id);
