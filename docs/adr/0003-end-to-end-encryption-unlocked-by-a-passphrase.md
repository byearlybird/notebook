# 0003. End-to-end encryption, with the key unlocked by a passphrase

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

Without encryption, anyone who can read a space's storage, including whoever runs the server, reads every record. An emailed code ([0002](0002-sign-in-with-an-emailed-code.md)) proves who the user is but gives the device no secret to encrypt with. The key has to reach each of a user's devices without the server ever being able to use it.

## Decision

We will seal everything that syncs on the device with one random 256-bit key per account, which the server stores only wrapped by the user's passphrase. Encryption is the only mode: sync starts only once the device holds the key. There is no recovery: a forgotten passphrase means a new passphrase, a new key and a new space, and everything that had synced is deleted.

## Alternatives

- **A key derived from the session, or held by the server.** The server could then read the data, which is the thing being prevented.
- **A printed recovery key.** It adds a second secret users must keep and will lose.

## Consequences

- The server never sees the passphrase or the key. A device asks for the passphrase once and keeps the unlocked key as a non-extractable `CryptoKey`.
- A new key always means a new space, so a space never holds values sealed with two keys.
- The key a device holds also says whose data it holds, so signing out deletes it with the local data.
- A forgotten passphrase loses everything that synced. The app warns first, but nobody can help afterwards.
- The server passes sync requests on unread, so it cannot check that they are sealed. That rests on the client.
- The server still sees metadata: who syncs and when, how many records a space holds, their sizes and when they change.
- The server serves the app's code, so a compromised build or injected script can use an unlocked key. A non-extractable key only stops the raw key being copied off the device.
- Anyone with a session, or the accounts database, can guess passphrases offline against the wrapped key. Passphrases need at least 12 characters, and the key-derivation parameters are recorded with each wrapped key so they can be raised.

## Revisit when

- People lose their data to forgotten passphrases often enough to justify a recovery secret.
- A device needs to come by the key another way, such as receiving it from a device already unlocked. That changes the session, not the database or the server.
