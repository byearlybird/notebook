# 0013. Who a user is, apart from what they own

- **Status:** Accepted
- **Date:** 2026-12-20

## Context

Starling's server proved who a user is and kept what they own in one module: one query joined a session to its user and its space, and one batch deleted both. Sign-in by emailed code ([0002](0002-sign-in-with-an-emailed-code.md)) is the part we may replace, with a provider's sign-in or a hosted service, and the part we least want to maintain. Spaces, key bundles and sync are the part we keep. Replacing the first meant rewriting the second.

## Decision

We will keep identity and accounts as two modules of the server that share one value: a user ID we mint, which never changes. Identity answers who a request is from; everything else knows a user only by that ID. Identity finds the user by a provider and that provider's own name for them, so an emailed code is one provider among any we add.

## Alternatives

- **A separate auth Worker.** The same seam, with a deploy, a binding and a contract to version, for one caller. A module can move into its own Worker later if a second caller appears.
- **A provider interface with several implementations.** There is one way to sign in. The right shape for a second is clearer once it exists.
- **Use a provider's user ID as ours.** Changing provider would then strand every space and key bundle.

## Consequences

- Adding or changing a provider adds rows that point at users who keep their ID, so nobody loses a space or a key bundle.
- Replacing sign-in touches the identity module, its routes and its tables. Sync, keys and encryption ([0003](0003-end-to-end-encryption-unlocked-by-a-passphrase.md)) do not change, and a user still needs their passphrase however they signed in.
- The client has the same seam: sign-in is apart from the session, which is only told who signed in, and the sign-in screen takes nothing else.
- Deleting an account is three steps, not one batch: its sessions end, what it owns goes, then the user. One that stops part way leaves the user signed out with the account partly there, to sign in and delete again; the user's row is still referred to by what it owns, so nothing is left unreachable.
- A request that needs an account costs two database reads, where one join did.
- Only identity reads the session cookie, so how a session is carried can change without the other routes knowing.

## Revisit when

- Something besides the sync server needs to know who a user is, such as billing or an app's own Worker. That is the case for a separate service.
- Identity moves to a store that the accounts database cannot refer to.
