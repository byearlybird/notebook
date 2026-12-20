# Internals

Which file does what, and how the tests run. Part of [`@byearlybird/starling-client`](../README.md). Paths are relative to `packages/starling-client`.

| File              | Responsibility                                                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `account.ts`      | `connect`: what StarlingDB's client takes (`device`, `fetch`, `openOptions`) and `openAccount`, which opens the session over the app's data                                                                        |
| `account-data.ts` | `accountData`: which files a device shows, joining what it made signed out to the account, and checking and deleting what it holds                                                                                 |
| `session.ts`      | `openSession`: the account session's state, and reacting to it and to the device's key: starting and stopping sync of its data, a `SessionData`, and removing data that is not the account's. It knows no database |
| `passphrase.ts`   | `openPassphrase`: the account's key on this device, checking it against the server's bundle, and setting up, unlocking, resetting and changing the passphrase                                                      |
| `account-key.ts`  | The account's key and its bundle: making a key, wrapping it with a passphrase, unwrapping it, and parsing a bundle                                                                                                 |
| `accounts.ts`     | `httpAccountClient`, for the server's `me`, `auth/sign-out` and `auth/delete-account`, and the session this device saves                                                                                           |
| `sign-in.ts`      | `httpSignIn`, for the server's `auth/code` and `auth/verify`, which tells the session who signed in: the part another way to sign in replaces                                                                      |
| `keys.ts`         | `httpKeyClient`, for the server's `keys` route, and the IndexedDB database where the device keeps the key it unlocked                                                                                              |
| `device.ts`       | `webviewDevice`: deleting the app's records and key and reloading the page                                                                                                                                         |
| `http.ts`         | Requests to the server's routes, and `ServerError` for the ones it refuses                                                                                                                                         |

```bash
pnpm exec vp run --filter @byearlybird/starling-client test
```

The session's tests run against fakes of the server and of an app's data, and `account-data.test.ts` against StarlingDB itself, in memory. A file that needs the page asks for happy-dom with a `@vitest-environment` comment.
