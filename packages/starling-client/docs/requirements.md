# Requirements

What the package's modules meet. Update this with behavior changes. Part of [`@byearlybird/starling-client`](../README.md). Paths are relative to `packages/starling-client`.

## Session (`session.ts`)

- Apps can see who the device syncs as, and whether it waits for a sign-in, a passphrase, the network, or nothing
- Users can sign in with a code sent to their email, and what they made before signing in joins their account
- Users can sign out, which removes their data from the device, and apps can tell first whether that would lose unsynced changes
- Users can delete their account, which removes what it synced everywhere and their data from the device
- Users whose session ended before their changes synced keep them until they sign in again to sync them, or remove them
- A session that ends while the app is open is noticed without a reload, once the server refuses a request
- Data from one account never syncs into another: the device removes it before anything syncs
- The session drives its data through four calls and a delete, and knows no database
- Devices that already sync keep syncing when the server cannot confirm their session because it is unreachable, and the session is confirmed once the server is reachable again, without a reload
- Closing stops the session's background work
- Every webview and server part can be replaced, so the session is tested without either

## The app's files (`account.ts`, `account-data.ts`)

- Apps can see which files to show: the device's own, or the signed-in account's, syncing or not
- Each account's space has files of its own, so a device never shows one account's records as another's
- What a device made signed out joins the account on signing in, once, and joining again adds nothing
- A file never syncs with another space than the one it first synced with
- A file an account's session will sync is not shown before it can, and the page reloads rather than leave one open without sync
- A sync the server answers 401 tells the session it ended
- Apps say only how to open their data, whether it is empty and how to copy it; one handle may cover several files
- Apps can test how their data joins an account without a session, a server or a page

## Passphrase encryption (`passphrase.ts`, `account-key.ts`)

- Everything that syncs is sealed with the account's key, which a device unlocks with the user's passphrase; nothing syncs until it has
- Users choose a passphrase for their account the first time they sync, and enter it once on each other device
- Users who forget their passphrase can start over with a new one, which deletes all their data on the server and every device
- Users can change their passphrase without syncing anything again
- A device whose data is from before a reset on another device asks for the new passphrase, then removes that data
- A device never syncs with a key that is no longer the account's
- The key tells whose data a device holds, so another account's data leaves as soon as the session is confirmed, before the user unlocks anything

## Server clients (`accounts.ts`, `sign-in.ts`, `keys.ts`)

- Signing in is apart from the session, which is only told who signed in, so a sign-in screen needs nothing else of the account
- Requests go to the routes of the `server` the app names, through its shell's `fetch`, which keeps the session cookie
- Responses are parsed on arrival, and refusals carry the server's message; a key saved elsewhere since this device read it is reported as such
- The device keeps the key it unlocked so that it cannot be read back out, and its saved session survives restarts
