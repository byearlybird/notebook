# Plates

A food journal by early bird for eating by feel rather than by calories. After
a meal, rate how full you are and how healthy the plate was; Trends shows how
often meals land on target. It works offline and signed out, and syncs
end-to-end encrypted when you sign in.

**Status:** beta. Live at [plates.byearlybird.com](https://plates.byearlybird.com).

![Plates' timeline: meals under their day, each with a fullness and a health rating](docs/screenshot.png)

## Develop locally

Needs Node 24 and pnpm. Run everything from the repo root:

```sh
pnpm install
pnpm dev:plates                         # the page at http://localhost:1426
pnpm exec vp run --filter plates test   # unit tests
pnpm exec vp run --filter plates build  # type-check and build to dist/
```

One optional Worker adds features; without it the page still works, signed
out, with a fork and knife for every icon:

| Run beside it  | Port | Adds                                                                              |
| -------------- | ---- | --------------------------------------------------------------------------------- |
| `pnpm dev:api` | 8788 | Sign-in, sync and meal icons. Codes print in its terminal. Needs `wrangler login` |

Merging to `main` deploys it. The dev server runs no service worker, so test
offline and install behaviour against a build.
