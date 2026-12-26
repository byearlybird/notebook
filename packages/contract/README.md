# @studio/contract

The HTTP API as an [oRPC](https://orpc.dev) contract: each route's path, input,
reply and refusals, for Starling (sign-in, keys) and the AI features alike.
`apps/ai` implements the AI routes and `apps/api` the rest, and the apps and `starling-client` call it.

- `.`: the contract and its schemas.
- `./client`: `createApiClient`, for callers. The server never imports it.
- `./ids`: the IDs both sides make and check, with no oRPC behind them.

Changing a shape here changes the wire format, and an installed page can run an
old client for a while.

`POST /api/database/sync` is the one route outside the contract, since its body
is StarlingDB's own protocol. `syncQuery` and `parseSyncQuery` hold the part
that is ours.

```sh
bun test packages/contract
```
