-- Starling's accounts: users who sign in with a one-time code sent to their
-- email, their sessions, and their key bundles. There are no passwords; codes
-- and session tokens are stored only as SHA-256 hex hashes. Give Starling a
-- D1 database of its own, since these table names are generic; the apps that
-- share it share accounts.

-- One account per email, shared by every app that signs in against this
-- database.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at_ms INTEGER NOT NULL
) STRICT;

-- Each user's space in each app, made when they first sign in to it, so apps
-- sharing accounts never sync into each other's records. A new encryption key
-- removes all of a user's spaces, and each app makes a new one on its next
-- `me`.
CREATE TABLE spaces (
  user_id TEXT NOT NULL REFERENCES users (id),
  app_id TEXT NOT NULL,
  space_id TEXT NOT NULL UNIQUE,
  PRIMARY KEY (user_id, app_id)
) STRICT;

-- One live code per email: requesting another replaces it.
CREATE TABLE sign_in_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  attempts_left INTEGER NOT NULL
) STRICT;

-- Recent code requests, kept only as long as the rate limits look back.
CREATE TABLE code_requests (
  email TEXT NOT NULL,
  ip TEXT NOT NULL,
  requested_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX code_requests_by_email ON code_requests (email, requested_at_ms);
CREATE INDEX code_requests_by_ip ON code_requests (ip, requested_at_ms);
CREATE INDEX code_requests_by_time ON code_requests (requested_at_ms);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  expires_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_by_user ON sessions (user_id);

-- Each account's key bundle: its encryption key, wrapped with a key derived
-- from the user's passphrase. The server cannot open it; `bundle` is the
-- client's JSON, and `key_id` names the key inside it.
CREATE TABLE account_keys (
  user_id TEXT PRIMARY KEY REFERENCES users (id),
  key_id TEXT NOT NULL,
  bundle TEXT NOT NULL,
  updated_at_ms INTEGER NOT NULL
) STRICT;
