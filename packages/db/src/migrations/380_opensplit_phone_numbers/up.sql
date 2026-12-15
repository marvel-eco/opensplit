-- 380_opensplit_phone_numbers: a verified phone number per person, so friends
-- can find them from their phone's contacts (epic mobile-apps, MB-11).
--
-- Per user, not org, like push. A number belongs to one account: verifying it
-- again elsewhere moves it. phone_hash is SHA-256 (hex) of the E.164 number;
-- contact matching only ever compares hashes. findable is the person's own
-- "Let friends find me by this number" switch.
CREATE TABLE IF NOT EXISTS split_phone_numbers (
  user_id      TEXT PRIMARY KEY,
  e164         TEXT NOT NULL,
  phone_hash   TEXT NOT NULL,
  findable     INTEGER NOT NULL DEFAULT 1,
  verified_at  TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_split_phone_e164 ON split_phone_numbers (e164);
CREATE INDEX IF NOT EXISTS idx_split_phone_hash ON split_phone_numbers (phone_hash);

-- A code sent over WhatsApp, waiting to be typed back. One per person; the
-- code itself is stored hashed. sent_count/window_start rate-limit sends.
CREATE TABLE IF NOT EXISTS split_phone_codes (
  user_id       TEXT PRIMARY KEY,
  e164          TEXT NOT NULL,
  code_hash     TEXT NOT NULL,
  attempts      INTEGER NOT NULL DEFAULT 0,
  sent_count    INTEGER NOT NULL DEFAULT 1,
  window_start  TEXT NOT NULL,
  last_sent_at  TEXT NOT NULL,
  expires_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_split_phone_codes_e164 ON split_phone_codes (e164);
