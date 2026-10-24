# Protocol

`@starling/protocol`: what crosses between [the client's database](../client/src/db/README.md) and [the relay](../server/src/relay/README.md). It is plain TypeScript with no browser or Workers APIs, so the client, the relay and Node tests share it, and neither side depends on the other. It is not published on its own: the published packages bundle it.

| Export                          | File                | Contents                                                                                                                                                                                                                                                                                                |
| ------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@starling/protocol/result`     | `src/result.ts`     | `Result`, `Ok` and `Err` for failures on bad input, and `absurd`, which ends every `switch` over a union ([code-conventions](../../../../docs/decisions/code-conventions.md))                                                                                                                           |
| `@starling/protocol/ids`        | `src/ids.ts`        | `Branded`, the branded IDs and log positions (`SpaceID`, `DeviceID`, `KeyID`, `BlobID`, `JobID`, `Seq`, `MutationID`, `Epoch`) and `Ciphertext`, their parsers and the functions that make new ones, `ParseError`, `describeParseError` and `orThrow`                                                   |
| `@starling/protocol/sync`       | `src/sync.ts`       | The sync wire format (`MutationEnvelope`, `LogEntry`, `OwnLogEntry`, `SegmentPart`, `PullResponse`), parsing client pushes, pulls and compaction requests at the relay and the relay's answers at the client, the requests and results the relay's RPC methods use, and the change feed's `FeedMessage` |
| `@starling/protocol/account`    | `src/account.ts`    | The signed-in `User` that the relay's `me` route sends, and its parser                                                                                                                                                                                                                                  |
| `@starling/protocol/files`      | `src/files.ts`      | Blob IDs, reservations, upload parts and blob listings for encrypted files, their limits, and their parsers                                                                                                                                                                                             |
| `@starling/protocol/routes`     | `src/routes.ts`     | `relayPath(basePath?)`, the prefix every Starling route lives under, which the server serves and the client calls: `/relay/`, or `relay/` below a base path                                                                                                                                             |
| `@starling/protocol/is-record`  | `src/is-record.ts`  | `isRecord`, the shape check before reading a JSON object's fields, shared by `@byearlybird/starling-server` and `@byearlybird/starling-client`                                                                                                                                                          |
| `@starling/protocol/test-utils` | `src/test-utils.ts` | For tests: `valid`, a parse's value or a failed test, and one function per brand, such as `spaceID("space-1")`, so tests never cast                                                                                                                                                                     |

Every parser returns a `Result` whose error is a `ParseError`; the relay turns one into a 400 saying why, and the client into a rejected request. Every union, on the wire and off it, is told apart by `kind`.

## Requirements

### Results and IDs (`src/result.ts`, `src/ids.ts`)

- Input that fails to parse is a value saying why, never an exception, so callers at a boundary decide what it becomes
- IDs and log positions that share a primitive type cannot be swapped for one another, and plaintext cannot pass for ciphertext, at no cost at runtime
- Each brand is made only by the function that checks it, or by one that makes a new value
- Input no caller can handle, such as a broken relay's response, can be unwrapped in one call that throws saying what failed and why

### Sync (`src/sync.ts`)

- Client input is parsed into trusted values once, at the relay's boundary, so the space object never sees malformed requests
- A push names its device and lists envelopes with increasing mutation IDs; each envelope carries only the metadata the relay may read, and an opaque payload of bounded size
- Every payload names the key that encrypts it; plaintext is refused
- A pull names its device and the position it has reached, with its progress through a segment there, and its page size is bounded
- A pull returns segments' parts before entries; each part carries the range it replaced and its place among the segment's parts
- Compaction requests name a job, a range, or a part, and uploads are bounded like payloads
- The change feed says that the log has a new head
- A pull page names each item's kind: another device's entry, the caller's own entry without its payload, or a segment's part
- The relay's answers are parsed on arrival at the client, checking that a page starts where the client asked and that only its own entries lack payloads

### Files (`src/files.ts`)

- File requests are parsed into trusted values at the relay's boundary, and its responses on arrival at the client
- Blobs are named by random IDs, and their sizes, parts and pages are bounded
- Listings carry the relay's clock, so clients judge a blob's age without trusting their own

### Account (`src/account.ts`)

- Responses are parsed into trusted values once, on arrival, so a malformed response fails with its cause
