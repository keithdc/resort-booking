-- 049: "Forgot your password?" for every staff account (docs/12 email, docs/13 section 16).
--
-- A person asks for a reset on the login page with their email. If the address belongs to an active account, one row is
-- written here and a link goes out by email. The link carries a random 32-byte token; only its SHA-256 hash is stored, so a
-- database leak cannot be turned into a working link. A row works once (used_at), for one hour (expires_at), and asking again
-- invalidates the earlier rows of that person. Using it sets a new password, ends every session of the account and leaves
-- two-step verification exactly as it was (the next sign-in still asks for the code).
--
--   staff_user_id    the account (deleted with it).
--   token_hash       SHA-256 of the token, 64 hex characters, unique. The token itself is never stored or logged.
--   expires_at       when the link stops working (an hour after it was asked for).
--   used_at          set when it was used, or when a newer request replaced it. NULL = still open.
--   created_ip_hash  the salted hash of the network that asked (never the address), for abuse investigation.
--
-- Rows are tidied by the hourly sweeper (expired or used rows older than a day). Safe on existing data: a new table.
-- Replayable: IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_user_id uuid NOT NULL REFERENCES staff_users (id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_ip_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT password_reset_tokens_hash_shape CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT password_reset_tokens_expiry CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS password_reset_tokens_hash_idx ON password_reset_tokens (token_hash);
CREATE INDEX IF NOT EXISTS password_reset_tokens_open_idx ON password_reset_tokens (staff_user_id) WHERE used_at IS NULL;
CREATE INDEX IF NOT EXISTS password_reset_tokens_expiry_idx ON password_reset_tokens (expires_at);
