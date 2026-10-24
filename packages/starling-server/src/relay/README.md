# Relay

The server side of Starling's sync, inside [`@byearlybird/starling-server`](../../README.md). Data syncs within _spaces_: each space is a `SpaceObject`, a SQLite-backed Durable Object whose log orders the changes clients push and serves them back in pages. The wire format it shares with clients is in [`@byearlybird/starling-protocol`](../../../starling-protocol/README.md). The package exports `SpaceObject`; apps serve the routes through `createServer`, whose sign-in says who each request is from, and nothing here is exported on its own.

| File                  | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `space.ts`            | `SpaceObject`, the Durable Object holding one space's ordered log that sync clients push to, pull from and compact, with its WebSocket change feed and its blobs' reservations, and `CompactionPolicy`, which a subclass overriding `compactionPolicy()` can change; workerd only                                                                                                                                                                                                                                                                                      |
| `http.ts`, `files.ts` | `syncRoutes`, `blobRoute(name)` and `relayRoute(name)`, which picks between them, each taking a `RelayContext`; `serveRoute`, `routeName`, `failure`, `invalid` and `readBody`, which every route of the server uses; `filesContext` and `deleteSpaceBlobs`; workerd only                                                                                                                                                                                                                                                                                              |
| `test-utils.ts`       | `@byearlybird/starling-server/test-utils`, unpublished, for tests in Node: runs `test-worker.ts` (configured by `wrangler.relay-test.jsonc`) in local workerd, serving the relay's routes with every request signed in as the owner of the space it names; `testRelay()` returns a new, empty space, and `testSyncURL()` where the test Worker serves the sync routes to anyone. The test Worker's spaces compact after four entries, merge two segments of a level, and forget devices two seconds after they pull; the server's own test Worker uses the same spaces |

## Routes

`createServer` serves these below `/relay/`, or `relay/` below its `basePath`, beside sign-in, `me` and keys, with one `RelayContext` per request: the request, `user()`, which looks up the session on the first call, the spaces, and the files options for the request's `env`. An app's Worker exports the Durable Object and binds it in `wrangler.jsonc` (a `durable_objects` binding and a `new_sqlite_classes` migration naming the class); the [server README](../../README.md) shows the whole setup.

Each account syncs only its _personal_ space, the one its `User` names. A sync request without a user is a 401, and one naming any other space is a 403. The routes:

| Route                                                                                                                                | Does                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST sync/push`, `GET sync/pull`, `GET sync/events`                                                                                 | Sync with the account's space's log, and listen to its change feed over a WebSocket. A pull from a position a segment replaced gets that whole segment |
| `POST sync/compact/plan`, `GET sync/compact/log`, `GET sync/compact/segment`, `POST sync/compact/upload`, `POST sync/compact/commit` | Compact the log: take a job, read the entries or segments it folds, upload the result's parts and commit them. A job no longer current is a 409        |

Positions, limits and part numbers in a query are decimal digits, so an empty or other form, such as `after=`, is a 400 rather than 0. Every payload is encrypted, so a push holding any envelope without a `keyID` is a 400 and appends nothing; a client that would send plaintext, such as through a bug, cannot. Each push that appends sends `{ kind: "head", head }` on the space's change feed. A pull page's items each name their `kind`: `entry`, `own-entry` (the caller's own, without its payload) or `segment`. An app's Worker deletes a space with `env.SPACES.getByName(spaceID).destroy()`, which removes its whole log and closes its change feeds, and its files with `deleteSpaceBlobs`; no route exposes either. Requests that change data and that a browser marks as cross-site (`Sec-Fetch-Site`) are refused, since sessions are cookies.

`relayPath(basePath)` in `@byearlybird/starling-protocol/routes` gives the prefix, and `routeName(request, prefix)` a request's path below it, or undefined outside it. `serveRoute(route, request, context)` serves a route: a result object becomes uncached JSON, a missing route or method a 404 or 405, and cross-site requests that change data are refused; `context` is built only for a request it accepts. Handlers refuse invalid input themselves: the protocol's parsers return a `Result`, `readBody(request)` too, and `invalid(error)` turns a `ParseError` into a 400 saying why. Nothing a handler throws becomes a 400, so a bug is a 500, not a refusal.

The space object's results are unions told apart by `kind`, such as a pull's `page` or `cursor-ahead`, and a reservation's `complete`, `reserved`, `multipart`, `conflict`, `too-large` or `over-quota`; the routes handle each with an exhaustive `switch` ([code-conventions](../../../../docs/decisions/code-conventions.md)). IDs and log positions are branded types from `@byearlybird/starling-protocol/ids`.

### Files

`createServer`'s `files: { bucket: (env) => env.FILES, maxBlobBytes?, quotaBytes? }` stores encrypted files in an R2 bucket (an `r2_buckets` binding); without it, the file routes are a 404. Clients encrypt each file before uploading it ([encrypted-files](../../../../docs/decisions/encrypted-files.md)), so the relay stores blobs of ciphertext at `<spaceID>/<blobID>` and learns only their sizes and when they move. Access follows sync: an account reaches only its personal space's blobs, named by `?space=`.

| Route                              | Does                                                                                                                                                                                                                                                                                                              |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST blobs/{id}`                  | Reserves `{ size, multipart }` bytes; returns `{ kind }`: `complete` when stored, `reserved` to upload in one request, or `multipart` with the `uploadID` to send parts to, the same one each time. 413 past `maxBlobBytes` (1 GiB) or the space's `quotaBytes` (10 GiB, counting uploads in progress for a week) |
| `PUT blobs/{id}`                   | Uploads a reserved blob of at most 64 MiB in one request, of exactly the reserved size                                                                                                                                                                                                                            |
| `PUT blobs/{id}/parts/{n}?upload=` | Uploads one part of the blob's multipart upload, returning `{ partNumber, etag }`; every part but the last is `PART_BYTES` and the last holds the rest, else 400. 404 once the upload is gone, so the client reserves again                                                                                       |
| `POST blobs/{id}/complete?upload=` | Completes the upload with `{ parts }`; an object of another size than reserved is deleted                                                                                                                                                                                                                         |
| `GET`, `HEAD blobs/{id}`           | Reads the blob, or the byte range a `Range` header asks for                                                                                                                                                                                                                                                       |
| `DELETE blobs/{id}`                | Deletes the blob                                                                                                                                                                                                                                                                                                  |
| `GET blobs?after=`                 | Lists the space's blobs a page at a time, with the relay's clock, so clients can delete those no record names                                                                                                                                                                                                     |

Each space's object keeps a row per blob: its size, whether it is complete, when it was reserved or its multipart upload started, and that one upload, so a reservation bounds the parts it can hold and expires no sooner than the bucket aborts them. An upload whose part or completion fails, whose blob is deleted, or whose blob is then put in one request, is aborted, so its parts leave the bucket rather than waiting out R2's week outside the quota; that includes one started while the blob's single request or deletion was under way, which completing or deleting the blob hands back to abort. A blob is forgotten before its object is deleted, and completing one checks that its row still holds the size uploaded, so a single request still arriving when its blob is deleted, or deleted and reserved again with another size, deletes what it put rather than leaving an object outside the quota. `deleteSpaceBlobs(bucket, spaceID)` deletes every blob of a space, alongside `destroy()` on its object.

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
- Clients holding the key can replace a stretch of the log, or consecutive segments, with a segment they made; the relay keeps every change until then, and segments in their place after, so clients can catch up from the start
- The relay chooses what to compact from metadata alone, one job at a time, in bounded stretches of the log or merges of segments of one level
- A segment replaces its input only if the job is still current and its input unchanged, all at once; an abandoned job is discarded
- Compaction waits for the position of every device that pulled within the retention period, so those devices catch up from entries; a position inside a segment gets the whole segment, and progress through a segment a merge replaced starts the new one
- Segments return in parts, which a client can resume between, and tell each device the last of its own changes they hold
- Resending changes stays safe after compaction removes their entries
- Invalid requests are rejected before they reach the log
- The log persists across restarts of its object, and a space of another schema version is rejected without changing it
- Each push that appends tells the log's connected listeners its new head
- An app can delete a space and everything in its log, such as when the key that encrypted it is replaced
- A space keeps a record of its files' blobs, with their sizes, holds them to a size and quota, and lets each reservation have one multipart upload, whose parts hold at most the reserved bytes; a reservation left incomplete for a week stops counting and must be reserved again, within the quota, before it uploads

### Routes (`http.ts`)

- Each sync request names a space, and is allowed or refused before it reaches the space: an account syncs only its personal space
- A refused request tells a signed-out client apart from one naming a space that is not its own
- Clients can send their changes and receive changes after a position they have reached
- Accepted changes become available to other clients in one order
- Clients can catch up from any position, however far behind, including one compaction replaced
- Only an account's clients can compact its space
- Connected clients are told when new changes are available
- The server handles change contents without reading them
- Clients can learn who is signed in
- Cross-site requests that change data are refused
- Pushes with a change that names no encryption key are refused
- Apps that give the relay a bucket can store encrypted files: clients reserve room, upload in one request or in parts, read whole files or ranges, list and delete them
- File uploads keep within their reservation and the space's quota, and an upload of another size than reserved is discarded
- A space's files can be deleted together, such as with its log
- Invalid requests are rejected without changing stored data
- Repeated requests are safe
- Paths outside the routes are left to the app; unknown paths and methods under the routes are refused
- A Worker's other routes can be served with the relay's handling of results, refusals and cross-site requests
- Invalid input is refused with why, and only by the handler that parsed it; an exception is a bug, never a refusal
