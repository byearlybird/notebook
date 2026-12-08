# Sync

`earlybird-sync`: the one [Starling server](../../packages/starling-server/README.md) every studio app signs in and syncs through, so an account is one email and one passphrase across apps, with a space of its own in each. It holds the accounts database (`earlybird-accounts`), each space's StarlingDB database (a `DatabaseObject` Durable Object) and the email binding. The Tauri apps call Starling's routes at `https://sync.byearlybird.com/api/` with Tauri's HTTP plugin, from outside the webview, naming the app in the `earlybird-app` header (each app's `src/client.ts`). Only production has that address. See [starling-packages](../../docs/decisions/starling-packages.md).

- `src/index.ts`: the apps it serves, by ID, with their names and sign-in email addresses. An app's ID names its spaces, so it never changes. A new app adds itself here and sends its ID in the header.
- `wrangler.jsonc`: production, and `development`, which `pnpm dev:sync` serves on port 8788 for the apps in development, printing sign-in codes instead of sending them.

```sh
pnpm dev:sync                           # migrate and serve the development Worker on port 8788
pnpm exec vp run --filter sync build    # type-check
pnpm exec vp run --filter sync release  # migrate and deploy production
pnpm exec vp run --filter sync types    # after changing bindings
```

Merging to `main` releases it (`.github/workflows/deploy.yml`). Its behavior is the server package's, tested there.
