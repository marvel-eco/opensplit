-- 270_identity_user_avatar: a profile picture per person.
--
-- Context: identity
--
-- Design rules:
--   * Additive: one nullable column. NULL (every row before this) means no
--     picture; the console falls back to initials.
--   * Holds an https:// URL (e.g. the Google sign-in picture) or a small
--     data:image/(jpeg|png|webp);base64 URL (<= 300 KB). Validated in code
--     (identity-worker handlers/profile.ts).

ALTER TABLE identity_users ADD COLUMN avatar_url TEXT;

-- column identity_users.avatar_url: The person's profile picture (https URL or small image data URL); NULL means none.
