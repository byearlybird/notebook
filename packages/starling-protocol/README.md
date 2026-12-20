# @byearlybird/starling-protocol

What the Starling client and server share: branded IDs with their parsers, the
signed-in user's shape, and the routes. Neither side depends on the other.

```sh
pnpm --filter <your-package> add @byearlybird/starling-protocol --workspace
```

```ts
import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import { API_PATH } from "@byearlybird/starling-protocol/routes";
import { describeParseError } from "@studio/utils";

const id = parseSpaceID(42);
console.log(id.ok ? id.value : describeParseError(id.error)); // Invalid space ID
console.log(API_PATH); // /api/
```

## What's in it

| Import        | Contents                                                            |
| ------------- | ------------------------------------------------------------------- |
| `/ids`        | `SpaceID` and `KeyID`, their parsers and creators, and base64url    |
| `/account`    | `User`, which the server's `me` route sends, and its parser         |
| `/routes`     | `API_PATH`, `ROUTES`, and a sync's query, built and parsed          |
| `/test-utils` | For tests: `valid`, and one function per brand, so tests never cast |

Every parser returns a `Result` from `@studio/utils`, never an exception. There
are no generated API docs; the four files in
[`src/`](https://github.com/byearlybird/studio/blob/main/packages/starling-protocol/src) are the reference,
[docs/wire.md](https://github.com/byearlybird/studio/blob/main/packages/starling-protocol/docs/wire.md) is every
route, and
[docs/requirements.md](https://github.com/byearlybird/studio/blob/main/packages/starling-protocol/docs/requirements.md)
lists what they meet.

## Runtimes

Any JavaScript runtime with Web Crypto: browsers, Cloudflare Workers and
Node 24. It uses no browser or Workers APIs, and ships TypeScript source with
no build step.

## When not to use it

- For anything only one side needs. That belongs in
  [the client](https://github.com/byearlybird/studio/blob/main/packages/starling-client/README.md) or
  [the server](https://github.com/byearlybird/studio/blob/main/packages/starling-server/README.md).
- For an app's own record types. Apps define theirs beside their data.
- To make an ID by casting. Use the parser or the creator, which is the point
  of the brand.

## Stability

Version 0.x and private to the [early bird studio](https://github.com/byearlybird/studio/blob/main/README.md) workspace: it
is not published to a registry and makes no semver promise. A breaking change
lands in the same commit as the apps it breaks.

Because both sides import it, changing a shape here changes the wire format:
client and server must change together. Background:
[Starling's packages](https://github.com/byearlybird/studio/blob/main/docs/adr/0001-starling-as-private-workspace-packages.md). License:
[MPL 2.0](https://github.com/byearlybird/studio/blob/main/LICENSE).
