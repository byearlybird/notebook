# @byearlybird/starling-protocol

What the Starling client and server share: branded IDs with their parsers
(`/ids`), the signed-in user's shape (`/account`) and the routes (`/routes`).
Neither side depends on the other. `/test-utils` makes branded values for
tests, so tests never cast.

Both sides import it, so changing a shape here changes the wire format.

```sh
pnpm exec vp run --filter @byearlybird/starling-protocol test
```
