-- 335_identity_native_auth_codes: single-use codes that hand an OAuth sign-in
-- from the system browser back to the SplitEco phone app (epic mobile-apps,
-- MB-3). The app proves it started the sign-in with a PKCE verifier. The row
-- never holds a readable token: only a hash of the code, and the session token
-- encrypted with a key derived from the code itself. Rows live 60 seconds and
-- are deleted on use.
CREATE TABLE IF NOT EXISTS native_auth_codes (
  code_hash   TEXT PRIMARY KEY,
  challenge   TEXT NOT NULL,
  sealed      TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_native_auth_codes_expires ON native_auth_codes (expires_at);
