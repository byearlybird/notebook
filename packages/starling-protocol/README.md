# Protocol

`@byearlybird/starling-protocol`: what crosses between [the client's database](../starling-client/src/db/README.md) and [the relay](../starling-server/src/relay/README.md). It is plain TypeScript with no browser or Workers APIs, so the client, the relay and Node tests share it, and neither side depends on the other.

| Export                                      | File                | Contents                                                                                                                                                                                             |
| ------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@byearlybird/starling-protocol/ids`        | `src/ids.ts`        | The branded IDs and positions (`SpaceID`, `DeviceID`, `KeyID`, `Label`, `Version`, `MutationID`, `Epoch`) and `Ciphertext`, their parsers and the functions that make new ones                       |
| `@byearlybird/starling-protocol/sync`       | `src/sync.ts`       | The record store's wire format (`PushedRecord`, `StoredRecord`, `PullPage`), parsing client pushes and pulls at the relay and the relay's answers at the client, and the change feed's `FeedMessage` |
| `@byearlybird/starling-protocol/account`    | `src/account.ts`    | The signed-in `User` that the relay's `me` route sends, and its parser                                                                                                                               |
| `@byearlybird/starling-protocol/routes`     | `src/routes.ts`     | `relayPath(basePath?)`, the prefix every Starling route lives under, which the server serves and the client calls: `/relay/`, or `relay/` below a base path                                          |
| `@byearlybird/starling-protocol/test-utils` | `src/test-utils.ts` | For tests: `valid`, a parse's value or a failed test, and one function per brand, such as `spaceID("space-1")`, so tests never cast                                                                  |

Every parser returns a `Result` whose error is a `ParseError`, both from `@studio/utils` with `isRecord`, `orThrow` and the other parse helpers; the relay turns one into a 400 saying why, and the client into a rejected request. Every union, on the wire and off it, is told apart by `kind`.

## Requirements

### IDs (`src/ids.ts`)

- Input that fails to parse is a value saying why, never an exception, so callers at a boundary decide what it becomes
- IDs and versions that share a primitive type cannot be swapped for one another, and plaintext cannot pass for ciphertext, at no cost at runtime
- Each brand is made only by the function that checks it, or by one that makes a new value
- Input no caller can handle, such as a broken relay's response, can be unwrapped in one call that throws saying what failed and why

### Sync (`src/sync.ts`)

- Client input is parsed into trusted values once, at the relay's boundary, so the space object never sees malformed requests
- A push names its device, its last mutation ID and its epoch, and at least one record, each once: a write with a base version and an encrypted value of bounded size, or a check with only a base version
- Every written value names the key that encrypts it; plaintext is refused
- A push's payloads together are bounded, so it fits one call to the space's object
- The change feed says that the space has a new head
- The relay's answers are parsed on arrival at the client, checking that a page starts where the client asked and follows versions to its cursor

### Account (`src/account.ts`)

- Responses are parsed into trusted values once, on arrival, so a malformed response fails with its cause
