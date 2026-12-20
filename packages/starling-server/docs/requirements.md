# Requirements

What the package's modules meet. Update this with behavior changes. Part of [`@byearlybird/starling-server`](../README.md). Paths are relative to `packages/starling-server`.

## Server (`src/index.ts`)

- A Worker serves sign-in, key bundles and sync with one call, under `/api/`, and refuses every other path
- Unknown paths and methods under `/api/` are refused

## StarlingDB databases (`src/database.ts`, `src/routes/database.ts`)

- An account can sync StarlingDB databases with its own space, and no other account's
- A space holds several databases, named by the app, each synced apart; a request must name one
- A space can have at most 1000 databases
- Deleting a space deletes every database it has

## Sign-in (`src/identity.ts`, `src/routes/auth.ts`)

- Users can sign in with a code emailed to them, without a password; the first sign-in creates their account
- An email address belongs to one user, whatever its letter case
- A code works once, for 10 minutes and at most 5 guesses, and a newer code replaces it
- Guesses at an email's codes are limited per day, however many codes it is sent
- Requests for codes are limited per email and per IP address
- Signing in sets a session that lasts until the user signs out or the device goes unused for 90 days; scripts cannot read it, and other sites cannot use it
- Clients can learn which account, if any, their session belongs to
- Codes and session tokens are never stored as they are
- Sign-in emails name the app; apps choose how they are delivered, and a server without a provider refuses to send rather than printing codes
- Users and sessions persist across restarts
- The rest of the server knows a user only by an ID that never changes, and learns who a request is from in one place
- A user is found by what vouched for them and its own name for them; a code sent to an email is the provider `email`, named by the address

## Accounts (`src/accounts.ts`, `src/routes/auth.ts`)

- An account has a space of its own in each app sharing the database, and only a session for that account may sync it
- Users can delete their account, which removes its sessions on every device, its key and everything it synced in every app; the same email can sign up again, as a new account
- Deleting an account signs out every device first, so none is given a new space while it goes; after a deletion that stops part way, signing in again finds what is left to delete

## Keys (`src/keys.ts`, `src/routes/keys.ts`)

- An account's key bundle can be read and saved only with a session for that account
- The server stores key bundles without being able to open them
- A save that does not replace the account's current key changes nothing, so devices saving at once cannot overwrite each other
- A new key moves the account to a new, empty space and deletes its spaces in every app; a new passphrase for the same key does neither

## Schema (`migrations/`)

- A new database gets the whole schema from one migration
