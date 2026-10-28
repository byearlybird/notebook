-- Recent guesses at sign-in codes, kept only as long as the guess limit looks
-- back. A new code replaces the old one with a fresh set of attempts, so this
-- is what bounds guesses at an email across many codes.
CREATE TABLE sign_in_attempts (
  email TEXT NOT NULL,
  attempted_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX sign_in_attempts_by_email ON sign_in_attempts (email, attempted_at_ms);
CREATE INDEX sign_in_attempts_by_time ON sign_in_attempts (attempted_at_ms);
