# Passphrase encryption

The account's key on a device. Part of [`@byearlybird/starling-client`](../README.md). Paths are relative to `packages/starling-client`.

Everything that syncs is sealed with the account's key, which a device unlocks with the user's passphrase ([encryption](../../../docs/adr/0003-end-to-end-encryption-unlocked-by-a-passphrase.md)). `session.encryption` says where that stands once signed in, and the opened session's `encryption` has its actions. While the device is still checking its key, the session shows `starting`.

Its states and actions:

| `encryption.kind`  | Means                                                                                                                                | Actions                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| `needs-passphrase` | The account has no key yet                                                                                                           | `setUpPassphrase`           |
| `locked`           | The account has a key this device does not hold. `resetElsewhere` means another device started over, which deleted everything synced | `unlock`, `resetPassphrase` |
| `unavailable`      | The device holds no key, and the server cannot be reached to unlock one                                                              |                             |
| `ready`            | The device holds the key and syncs                                                                                                   | `changePassphrase`          |

- **Nothing syncs without the account's key.** Setting up a passphrase makes the key (`createAccountKey`) and saves its bundle on the server; unlocking reads the bundle and opens it. The device keeps the unlocked key in IndexedDB as a `CryptoKey` it cannot read back out, so each device asks once. What it keeps is the key's `secret`, an HKDF key that only derives keys, which StarlingDB seals the app's records with; a key kept before 2026-12-08 holds none and is ignored, so that device asks for the passphrase again. With a confirmed session it checks its key against the server's before syncing, so a key reset elsewhere never syncs; offline, it syncs with the key it holds, and a key found before the server answered, or one the server could not be asked about, syncs no space but the one it already did until that check passes it; a check that could not reach the server runs again with growing delays up to a minute and whenever the device comes back online.
- **A forgotten passphrase starts over.** `resetPassphrase` saves a new key, which moves the account to a new, empty space and deletes the old one on the server; this device deletes its data but keeps the session and the new key, then reloads. Another device whose data is from before the reset shows `locked` with `resetElsewhere`, and unlocking with the new passphrase deletes its data the same way. Saving a key takes the account as the server saved it, so the device syncs the new space even if the network fails right after; the session asks the server again after unlocking or setting up a key, so a reset elsewhere reaches every device.
- **The key tells whose data the device holds.** A device's data and key are deleted together, so a confirmed session for another account than the key belongs to removes everything before anything syncs, and a mismatch with this account's key means a reset elsewhere.
