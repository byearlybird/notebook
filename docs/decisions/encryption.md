# End-to-end encryption, with the key unlocked by a passphrase

2026-12-08

Without encryption, anyone who can read a space's Durable Object, including whoever runs the server, reads every record. An emailed code ([accounts-and-spaces](accounts-and-spaces.md)) proves who the user is but gives the client no secret to encrypt with. Keys derived from the session or held by the server would let the server read the data; a printed recovery key adds a secret users must keep and will lose.

## Decision

- **Each account has one account key,** a random 256-bit secret made on the client the first time the account syncs. A device holds it as an HKDF key that can only derive keys, and gives it to StarlingDB as its `secret`; StarlingDB derives the keys that seal the app's records from it, under its own labels ([plates-starlingdb](plates-starlingdb.md)). The secret is used for nothing else.
- **Encryption is the only mode.** The session starts sync only once the device holds the key, and an account's file opens for sync only with the key's secret. The server hands sync requests to the space's database unread, so it cannot check that they are sealed: that rests on the client.
- **A new key always means a new space.** The server switches the account's space in the same batch that saves the new key bundle, conditional on the key it replaces, then deletes the old space, so a space never holds two keys' values.
- **A device comes by the key one way: the user's passphrase.** The session is the account session (`starting`, `signed-out`, `ended`, `signed-in`), and where the key stands is nested in `signed-in`, with its actions on the opened session's `encryption`. The key a device holds also tells whose data it holds, so the session removes another account's data before anyone unlocks anything.
- **The key is wrapped with the user's passphrase.** The server stores it only wrapped, in a key bundle per account in D1: PBKDF2-SHA-256, a random salt and 600,000 iterations (OWASP's figure), with the parameters recorded in the bundle. Starting sync on a device takes the emailed code and the passphrase. Devices keep the unlocked key in IndexedDB as a non-extractable `CryptoKey`, so each device asks once. Signing out deletes it with the local data.
- **There is no recovery.** A forgotten passphrase means a new passphrase, key and space, and all data deleted, unsynced changes included; the app warns first. Changing a known passphrase only re-wraps the key.

## Consequences

- The server still sees metadata: who syncs and when, and what StarlingDB's sealing leaves visible, which is how many records a space holds, their sizes and when they change.
- The server serves the app's code, so a compromised build or injected script can use an unlocked key. Non-extractable keys only stop the raw key being copied off the device.
- Anyone with a session, or the D1 data, can guess passphrases offline against the bundle, so passphrases need at least 12 characters.
- Another way to come by the key, such as receiving it from another device, means changing the session; the database and the server need no change.
- A key a device kept before 2026-12-08 holds no secret, so the device ignores it and asks for the passphrase once more.
- Until 2026-12-08 Starling sealed each record itself, for its own database: an AES-256-GCM key and an HMAC key for record labels, both derived from the same secret, with a relay that refused any record naming no key. That went with the database ([starling-packages](starling-packages.md)).

## Not adopted

| Tried                                                                                                          | Why not                                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An `Encryption` provider interface between the session and the passphrase, with `Client` typed by its provider | Removed on 2026-11-10. The passphrase was its only implementation and no app chose another, so the interface, its generics and the option cost more than they gave ([starling-packages](starling-packages.md)) |
