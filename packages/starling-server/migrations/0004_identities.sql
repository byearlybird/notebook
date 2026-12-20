-- How each user signs in. `provider` is what vouched for the user, and
-- `subject` is that provider's own name for them, which never changes. A
-- code sent to an email is the provider `email`, whose subject is the address.
-- Everything else refers to a user by `users.id`.
--
-- `users.email` stays unique, so one address is still one account. A provider
-- that vouches for an address already here could only add a row for that user,
-- and whether it should is not decided.
CREATE TABLE identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (id),
  PRIMARY KEY (provider, subject)
) STRICT;
CREATE INDEX identities_by_user ON identities (user_id);

INSERT INTO identities (provider, subject, user_id) SELECT 'email', email, id FROM users;
