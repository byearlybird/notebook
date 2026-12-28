# @studio/contract

The AI features' HTTP API as an [oRPC](https://orpc.dev) contract: each route's
path, input, reply and refusals. `@studio/ai` implements it and the apps call it.

- `.`: the contract and its schemas.
- `./client`: `createApiClient`, for callers. The server never imports it.

Changing a shape here changes the wire format, and an installed page can run an
old client for a while.
