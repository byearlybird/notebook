# The wire protocol

What a Starling client and server say to each other. Part of [`@byearlybird/starling-protocol`](../README.md). Paths are relative to `packages/starling-protocol`.

Every route is a path below `/api/` (`API_PATH`), named in `ROUTES` (`src/routes.ts`), which both sides import. Bodies are JSON, both ways, except a sync's, which is StarlingDB's own and passes through unread.

| Route                      | Does                                                                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST auth/code`           | Emails a six-digit sign-in code to `{ email }`, answering `{ kind: "sent" }`; 429 with `Retry-After` past the rate limits                                                                         |
| `POST auth/verify`         | Exchanges `{ email, code }` for a session cookie and `{ account }`, creating the account and its personal space on first sign-in                                                                  |
| `POST auth/sign-out`       | Ends the session and clears its cookie                                                                                                                                                            |
| `POST auth/delete-account` | Deletes the session's account: its sessions, key bundle and its spaces in every app, with their records. A 401 without a session                                                                  |
| `GET`, `POST keys`         | Reads the account's key bundle, `{ bundle }`, null before it has one; saves `{ bundle, replaces }`, a 409 unless `replaces` is the current key ID (null for none)                                 |
| `GET me`                   | `{ me: { userID, email, spaceID } }`, or `{ me: null }` when signed out; clients sync the space it names. Extends a session in use                                                                |
| `POST database/sync`       | StarlingDB's sync for `?space=` and `&database=`, passed to its `DatabaseObject`; 401 without a session, 403 for another account's space, 409 past a space's limit, 410 once its space is deleted |

- **Session.** `auth/verify` sets an `HttpOnly`, `SameSite=Lax` cookie named `session`, and every later request carries it. There are no API keys or tokens.
- **Errors.** A refusal is `{ "error": "<why>" }` with a status that says what kind: 400 malformed, 401 no session, 403 not this account's or cross-site, 404 and 405 for an unknown route or method, 409 a key conflict or a full space, 410 a deleted space, 429 too many sign-in codes.
- **A 401 on a sync** is how a device that stays open learns its session ended. It then asks `me`.
- **Cross-site.** A POST that a browser marks as cross-site (`Sec-Fetch-Site`) is refused.
- **The app.** One server can serve several apps. Which app a request is for is the deployment's to say, not this protocol's: the studio's names it in a header its own Workers set ([apps/sync](../../../apps/sync/README.md)).
- **The key bundle** is the client's to shape (`packages/starling-client/src/account-key.ts`). The server checks only its `keyID` and its size.

There is no version. Client and server ship together from this repo, and an installed page can run an old client for a while, so a change here has to keep answering what that client sends.
