# Email-code sign-in and one space per account

2026-10-29

Apps should work without an account, and sign-up should take as little as possible when someone wants sync. Billing will need an email address and an account to charge. Passkeys have no recovery path and collect no email, OAuth needs per-provider setup, hosted auth costs money per user and moves identities elsewhere, and magic links often open in a different browser than the app.

## Decision

- **Sign-in is an emailed six-digit code.** The first sign-in creates the account. Sessions are opaque tokens, stored as hashes, in an HttpOnly, SameSite=Lax cookie, so scripts never read the token. A session lasts 90 days from when the device last used it: an ended session costs a device its local data and unlocked key, so only a device left unused should meet one. Codes expire, allow five guesses, and are rate limited per email and per IP (`CF-Connecting-IP`).
- **Each account has one space, and only that account syncs it.** A space is the unit of ordering, access and encryption: one record store, one local database, one key. The relay knows nothing about accounts; the server checks that a session owns the space a request names and refuses others.
- **The client session names the space.** It asks the server's `me` for the account's space once per start and passes it to `startSync(accountKey, spaceID)`; a database bound to another space rejects with a `SpaceMismatchError`, handled in one place.
- **Signing out deletes local data,** so no device holds another account's data. Data made before signing in waits in the outbox and joins the account that signs in.
- **Deleting an account deletes everything it synced, in every app,** since the apps share accounts: the user, its sessions, its key and its spaces. It takes a session and typing the account's email, not a fresh code: starting over with a new passphrase already deletes all synced data on the same terms. The email can sign up again, as a new account. Other devices find their session ended, and keep changes that never synced until the user removes them.

## Consequences

- Anonymous use needs no server and no account rows.
- Account recovery is the same as sign-in.
- Revoking a session does not close open WebSockets; a revoked client stops at its next push or pull.
- Nothing is shared between accounts. Sharing, when it comes, will likely be collections that opt into it, with a key per share wrapped for each member; the earlier design with shared spaces is kept on the `archive/shared-spaces` branch.
