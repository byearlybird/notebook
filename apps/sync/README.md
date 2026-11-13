# Sync

`earlybird-sync`: the one [Starling server](../../packages/starling-server/README.md) every studio app signs in and syncs through, so an account is one email and one passphrase across apps, with a space of its own in each. It holds the accounts database (`earlybird-accounts`), the spaces (`SpaceObject` Durable Objects) and the email binding. Every request names its app in the `earlybird-app` header. The web apps' Workers forward what reaches them past their assets, Starling's routes under `/api/`, over a service binding, setting the header; the native apps call `https://sync.byearlybird.com/api/` directly, from outside the webview, and send it themselves. Only production has that address: the preview Worker is reached only by the app Previews' bindings. See [starling-packages](../../docs/decisions/starling-packages.md).

- `src/index.ts`: the apps it serves, by ID, with their names and sign-in email addresses. An app's ID names its spaces, so it never changes. A new app adds itself here, then binds `SYNC` to `earlybird-sync` in its `wrangler.jsonc` (web) or sends the header (native).
- `wrangler.jsonc`: production; `preview`, `earlybird-sync-preview` with `earlybird-accounts-preview`, which app Previews bind to and which prints sign-in codes to its logs; and `development`, which each app's dev server runs beside it as an auxiliary Worker.

```sh
pnpm exec vp run --filter sync build    # type-check
pnpm exec vp run --filter sync release  # migrate and deploy production, then the preview Worker
pnpm exec vp run --filter sync types    # after changing bindings
```

Merging to `main` releases it before the apps (`.github/workflows/deploy.yml`). Its behavior is the server package's, tested there.
