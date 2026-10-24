# End-to-end encryption, with the key brought by a provider

2026-10-21

Without encryption, anyone who can read a space's Durable Object, including whoever runs the server, reads every record. An emailed code ([accounts-and-spaces](accounts-and-spaces.md)) proves who the user is but gives the client no secret to encrypt with. Keys derived from the session or held by the server would let the server read the data; a printed recovery key adds a secret users must keep and will lose.

## Decision

- **Each account has one account key,** a random AES-256-GCM key made on the client the first time the account syncs. It encrypts every payload with a fresh IV; the additional data is the payload's place in the log (space, device, mutation ID, epoch, key ID), so the server cannot move or relabel it.
- **Encryption is the only mode.** Sync cannot start without the key, and the protocol requires a key ID on every envelope, so the relay refuses plaintext and a client bug cannot leak data.
- **A new key always means a new space.** The server switches the account's space in the same batch that saves the new key bundle, conditional on the key it replaces, then deletes the old space, so a log never holds two keys' payloads.
- **How a device comes by the key is an `Encryption` provider, apart from the session.** The session is the account session only (`starting`, `signed-out`, `ended`, `signed-in`). The provider decides whether the space may sync yet and with which key, and brings its own states, nested in `signed-in`, and actions, on `client.encryption`. `Client` takes the provider as a type parameter, so an app's types say exactly which states it handles. The provider also reports whose data the device holds, so the session removes another account's data before anyone unlocks anything.
- **The default provider, `passphraseEncryption()`, wraps the key with the user's passphrase.** The server stores it only wrapped, in a key bundle per account in D1: PBKDF2-SHA-256, a random salt and 600,000 iterations (OWASP's figure), with the parameters recorded in the bundle. Starting sync on a device takes the emailed code and the passphrase. Devices keep the unlocked key in IndexedDB as a non-extractable `CryptoKey`, so each device asks once. Signing out deletes it with the local data.
- **There is no recovery.** A forgotten passphrase means a new passphrase, key and space, and all data deleted, unsynced changes included; the app warns first. Changing a known passphrase only re-wraps the key.

## Consequences

- The server still sees metadata: who syncs, when, how many transactions and how large, device IDs and epochs.
- The server can withhold or drop log entries, but cannot alter or move one without clients skipping it.
- The server serves the app's code, so a compromised build or injected script can use an unlocked key. Non-extractable keys only stop the raw key being copied off the device.
- Anyone with a session, or the D1 data, can guess passphrases offline against the bundle, so passphrases need at least 12 characters.
- Encryption grows payloads by a third, so a transaction holds at most 786,404 bytes of mutations.
- Another provider, such as one that receives the key from another device, needs no change to the session, the database or the relay.
