# Relay

The server side of Starling's sync, inside [`@byearlybird/starling-server`](../../README.md). Data syncs within _spaces_: each space is a `SpaceObject`, a SQLite-backed Durable Object whose log orders the changes clients push and serves them back in pages. The wire format it shares with clients is in [`@byearlybird/starling-protocol`](../../../starling-protocol/README.md). The package exports `SpaceObject`; apps serve the routes through `createServer`, whose sign-in says who each request is from, and nothing here is exported on its own.

| File            | Contents                                                                                                                                                                                                                                                                                                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `space.ts`      | `SpaceObject`, the Durable Object holding one space's ordered log that sync clients push to and pull from, with its WebSocket change feed; workerd only                                                                                                                                                                                                                          |
| `http.ts`       | `syncRoutes`, each taking a `RelayContext`, and `relayRoute(name)`, which looks one up by name; workerd only. The router they are served by, `serveRoute`, with `routeName`, `failure`, `invalid` and `readBody`, is `src/routes/serve.ts`, which every route of the server shares                                                                                               |
| `test-utils.ts` | `@byearlybird/starling-server/test-utils`, unpublished, for tests in Node: runs `test-worker.ts` (configured by `wrangler.relay-test.jsonc`) in local workerd, serving the relay's routes with every request signed in as the owner of the space it names; `testRelay()` returns a new, empty space, and `testSyncURL()` where the test Worker serves the sync routes to anyone. |

## Routes

`createServer` serves these below `/relay/`, or `relay/` below its `basePath`, beside sign-in, `me` and keys, with one `RelayContext` per request: the request, `user()`, which looks up the session on the first call, and the spaces. An app's Worker exports the Durable Object and binds it in `wrangler.jsonc` (a `durable_objects` binding and a `new_sqlite_classes` migration naming the class); the [server README](../../README.md) shows the whole setup.

Each account syncs only its _personal_ space, the one its `User` names. A sync request without a user is a 401, and one naming any other space is a 403. The routes:

| Route                                                | Does                                                                                |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `POST sync/push`, `GET sync/pull`, `GET sync/events` | Sync with the account's space's log, and listen to its change feed over a WebSocket |

Positions and limits in a query are decimal digits, so an empty or other form, such as `after=`, is a 400 rather than 0. Every payload is encrypted, so a push holding any envelope without a `keyID` is a 400 and appends nothing; a client that would send plaintext, such as through a bug, cannot. Each push that appends sends `{ kind: "head", head }` on the space's change feed. A pull page's items each name their `kind`: `entry` or `own-entry` (the caller's own, without its payload). An app's Worker deletes a space with `env.SPACES.getByName(spaceID).destroy()`, which removes its whole log and closes its change feeds; no route exposes it. Requests that change data and that a browser marks as cross-site (`Sec-Fetch-Site`) are refused, since sessions are cookies.

`relayPath(basePath)` in `@byearlybird/starling-protocol/routes` gives the prefix, and `routeName(request, prefix)` a request's path below it, or undefined outside it. `serveRoute(route, request, context)` serves a route: a result object becomes uncached JSON, a missing route or method a 404 or 405, and cross-site requests that change data are refused; `context` is built only for a request it accepts. Handlers refuse invalid input themselves: the protocol's parsers return a `Result`, `readBody(request)` too, and `invalid(error)` turns a `ParseError` into a 400 saying why. Nothing a handler throws becomes a 400, so a bug is a 500, not a refusal.

The space object's results are unions told apart by `kind`, such as a pull's `page` or `cursor-ahead`; the routes handle each with an exhaustive `switch` ([code-conventions](../../../../docs/decisions/code-conventions.md)). IDs and log positions are branded types from `@byearlybird/starling-protocol/ids`.

The browser connects with `httpRelay()` from [the client's database](../../../starling-client/src/db/README.md), which defaults to `/relay/` on the page's origin; pass `httpRelay({ url })` for a relay elsewhere, such as on another origin. Requests carry the page's cookies, so the server can read the session.

Tests named `*.worker.test.ts` run inside workerd through `@cloudflare/vitest-plugin`, with the server's other tests.

## Requirements

### Spaces (`space.ts`)

- A space keeps one log, ordering its clients' changes, and that order decides conflicts; each space has its own entries, devices and epoch
- The space object does not decide who may use it, and does not parse client input; the routes parse requests and check access before calling it
- Each accepted change receives a position that is later than every earlier change
- Change contents are opaque: the relay stores and returns them unchanged and never reads, validates, merges or transforms them
- The relay relies only on metadata about each change: its space, its position, its device, the device's change number, its schema epoch, its format and its encryption key reference
- Epochs never decrease along the log: the relay refuses new changes from an epoch earlier than the log has reached, records none of them, and tells the client which epoch it needs
- Resending changes a device already sent never records them twice
- Clients can read the log after any position they have reached, in pages bounded by entry count and payload size, so a page is always small enough to return
- Clients do not receive the contents of their own changes back, since they already hold them
- The relay keeps every change, so clients can catch up from the start
- Invalid requests are rejected before they reach the log
- The log persists across restarts of its object, and a space of another schema version is rejected without changing it; a space from before compaction was removed opens once it drops compaction's tables, unless it compacted
- Each push that appends tells the log's connected listeners its new head
- An app can delete a space and everything in its log, such as when the key that encrypted it is replaced

### Routes (`http.ts`)

- Each sync request names a space, and is allowed or refused before it reaches the space: an account syncs only its personal space
- A refused request tells a signed-out client apart from one naming a space that is not its own
- Clients can send their changes and receive changes after a position they have reached
- Accepted changes become available to other clients in one order
- Clients can catch up from any position, however far behind
- Connected clients are told when new changes are available
- The server handles change contents without reading them
- Clients can learn who is signed in
- Cross-site requests that change data are refused
- Pushes with a change that names no encryption key are refused
- Invalid requests are rejected without changing stored data
- Repeated requests are safe
- Paths outside the routes are left to the app; unknown paths and methods under the routes are refused
- A Worker's other routes can be served with the relay's handling of results, refusals and cross-site requests
- Invalid input is refused with why, and only by the handler that parsed it; an exception is a bug, never a refusal
