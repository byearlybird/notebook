# End-to-end encryption, with the key unlocked by a passphrase

2026-11-10

Without encryption, anyone who can read a space's Durable Object, including whoever runs the server, reads every record. An emailed code ([accounts-and-spaces](accounts-and-spaces.md)) proves who the user is but gives the client no secret to encrypt with. Keys derived from the session or held by the server would let the server read the data; a printed recovery key adds a secret users must keep and will lose.

## Decision

- **Each account has one account key,** a random 256-bit secret made on the client the first time the account syncs. Unlocking it derives, by HKDF-SHA-256 under a distinct `info` each, the AES-256-GCM key that encrypts every record's value and the label key below; the secret is used for nothing else, so no key serves two algorithms. The encryption key encrypts every record's value with a fresh IV; the additional data names the record and its writer (space, label, device, mutation ID, epoch, format, key ID), so the server cannot pass one record's value off as another's ([record-store](record-store.md)).
- **Each account also has a label key,** an HMAC-SHA-256 key derived beside the encryption key whenever a device unlocks it, and kept beside it as non-extractable. Labels and payloads persist on the relay, so the derivation's parameters are fixed: changing one means starting every space again. A record's label on the wire is the HMAC of its collection and ID, so the relay can tell records apart without learning either. Deriving it leaves key bundles as they were, so no account sets its passphrase again; a device that kept its key from before unlocks once more, since a kept key cannot be read back out to derive from.
- **Encryption is the only mode.** Sync cannot start without the key, and the protocol requires a key ID on every envelope, so the relay refuses plaintext and a client bug cannot leak data.
- **A new key always means a new space.** The server switches the account's space in the same batch that saves the new key bundle, conditional on the key it replaces, then deletes the old space, so a space never holds two keys' values.
- **A device comes by the key one way: the user's passphrase.** The session is the account session (`starting`, `signed-out`, `ended`, `signed-in`), and where the key stands is nested in `signed-in`, with its actions on `client.encryption`. The key a device holds also tells whose data it holds, so the session removes another account's data before anyone unlocks anything.
- **The key is wrapped with the user's passphrase.** The server stores it only wrapped, in a key bundle per account in D1: PBKDF2-SHA-256, a random salt and 600,000 iterations (OWASP's figure), with the parameters recorded in the bundle. Starting sync on a device takes the emailed code and the passphrase. Devices keep the unlocked key in IndexedDB as a non-extractable `CryptoKey`, so each device asks once. Signing out deletes it with the local data.
- **There is no recovery.** A forgotten passphrase means a new passphrase, key and space, and all data deleted, unsynced changes included; the app warns first. Changing a known passphrase only re-wraps the key.

## Consequences

- The server still sees metadata: who syncs, when, how many records a space holds, how often each changes and how large it is, which change together, device IDs and epochs. Labels are opaque, so it learns no collection, ID, field or value, though a tombstone's short length likely shows which records are deleted.
- The server can withhold a record's value or serve an older one, but cannot alter one or present it as another record's without clients skipping it.
- The server serves the app's code, so a compromised build or injected script can use an unlocked key. Non-extractable keys only stop the raw key being copied off the device.
- Anyone with a session, or the D1 data, can guess passphrases offline against the bundle, so passphrases need at least 12 characters.
- Encryption grows payloads by a third, so a record holds at most 786,404 bytes.
- Another way to come by the key, such as receiving it from another device, means changing the session; the database and the relay need no change.

## Not adopted

| Tried                                                                                                          | Why not                                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An `Encryption` provider interface between the session and the passphrase, with `Client` typed by its provider | Removed on 2026-11-10. The passphrase was its only implementation and no app chose another, so the interface, its generics and the option cost more than they gave ([starling-packages](starling-packages.md)) |
