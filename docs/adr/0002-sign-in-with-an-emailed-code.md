# 0002. Sign in with an emailed code

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

The apps work without an account, and sign-up should take as little as possible when someone wants sync. Billing will need an email address and an account to charge. Whatever proves identity also has to serve as account recovery.

## Decision

We will sign users in with a six-digit code sent to their email, and the first sign-in creates the account. A session is an opaque token, stored as a hash, in an `HttpOnly`, `SameSite=Lax` cookie, and it lasts for months from when the device last used it.

## Alternatives

- **Passkeys.** They have no recovery path and collect no email address.
- **OAuth providers.** Each provider needs its own setup.
- **Hosted auth.** It costs money per user and moves identities to another company.
- **Magic links.** A link often opens in a different browser from the one the app runs in.

## Consequences

- Account recovery is the same as sign-in. There are no passwords to store or reset.
- Scripts in the page never read the session token.
- Using an app signed out needs no server and no account rows.
- An emailed code proves who the user is but gives the device no secret to encrypt with, so sync also needs a passphrase ([0003](0003-end-to-end-encryption-unlocked-by-a-passphrase.md)).
- A six-digit code is guessable, so codes expire and are limited in guesses and in requests per email and per IP. Those limits are ours to keep right.
- A session that ends costs a device its local data and unlocked key, which is why sessions are long and extend with use.

## Revisit when

- Passkeys gain a recovery path that asks nothing more of the user.
- Billing or sharing needs a stronger proof of identity than access to an inbox.
