# Protocol

`@byearlybird/starling-protocol`: what [the client](../starling-client/README.md) and [the server](../starling-server/README.md) share. It is plain TypeScript with no browser or Workers APIs, so both sides and Node tests use it, and neither side depends on the other.

| Export                                      | File                | Contents                                                                                                                            |
| ------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `@byearlybird/starling-protocol/ids`        | `src/ids.ts`        | The branded IDs (`SpaceID`, `KeyID`), their parsers and the functions that make new ones, and base64url                             |
| `@byearlybird/starling-protocol/account`    | `src/account.ts`    | The signed-in `User` that the server's `me` route sends, and its parser                                                             |
| `@byearlybird/starling-protocol/routes`     | `src/routes.ts`     | `API_PATH`, the prefix every Starling route lives under, which the server serves and the client calls: `/api/`                      |
| `@byearlybird/starling-protocol/test-utils` | `src/test-utils.ts` | For tests: `valid`, a parse's value or a failed test, and one function per brand, such as `spaceID("space-1")`, so tests never cast |

Every parser returns a `Result` whose error is a `ParseError`, both from `@studio/utils` with `isRecord`, `orThrow` and the other parse helpers; the server turns one into a 400 saying why, and the client into a rejected request.

```bash
pnpm exec vp run --filter @byearlybird/starling-protocol test
```

## Requirements

### IDs (`src/ids.ts`)

- Input that fails to parse is a value saying why, never an exception, so callers at a boundary decide what it becomes
- IDs that share a primitive type cannot be swapped for one another, at no cost at runtime
- Each brand is made only by the function that checks it, or by one that makes a new value

### Account (`src/account.ts`)

- Responses are parsed into trusted values once, on arrival, so a malformed response fails with its cause
