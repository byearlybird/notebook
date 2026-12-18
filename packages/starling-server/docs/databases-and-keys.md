# Databases and keys

What the server stores for each space and account. Part of [`@byearlybird/starling-server`](../README.md). Paths are relative to `packages/starling-server`.

## StarlingDB databases

The apps keep their records in [StarlingDB](https://starlingdb.dev) ([plates-starlingdb](../../../docs/adr/0005-app-records-in-starlingdb.md)). A space can hold several databases ([multiple-databases](../../../docs/adr/0010-a-space-holds-several-databases.md)). Each is a `DatabaseObject`, StarlingDB's `SyncedObject`, in the `databases` namespace `createServer` is given, named `<space>/<database>` (`src/database.ts`). Deleting a space also deletes the one object each space had before databases were named, named by the space alone. `database/sync` checks that the session's account owns the space, then hands the request over unread.

- **The server lists a space's databases** in `space_databases`, when each first syncs, since it cannot read the records an app lists them in. A space may have 1000; a sync to one more is refused with a 409.
- **Only a whole space is deleted.** It destroys every object the space lists, which then answer every sync with a 410. A database an app deletes stays on the server, sealed, until then, and counts against the 1000.

## Encryption keys

Records are sealed on the client with the account's key ([encryption](../../../docs/adr/0003-end-to-end-encryption-unlocked-by-a-passphrase.md)), by StarlingDB; the server passes them on unread and cannot check them. The server keeps each account's key bundle, which only the user's passphrase opens, and never sees the passphrase or the key.

- **Conditional in SQL:** a save applies only if the account's current key ID is `replaces`, so two devices setting up at once cannot both win.
- **A new key ID means new spaces.** The same batch removes the account's space in every app and gives it a new one in the app that saved, then the old spaces' databases are destroyed, since nothing could decrypt them; other apps get theirs on their next `me`; devices still bound to the old space get a `SpaceMismatchError` instead of mixing keys in one space. Saving the same key ID, after a passphrase change, keeps the space. The deletion is not retried: if it fails after the account has moved, what is left stays unreadable.
- The server checks only the bundle's key ID and size (4 KB); the rest is the client's.
