# Sync

`earlybird-sync`: the one [Starling server](../../packages/starling-server/README.md) every studio app signs in and syncs through, so an account is one email and one passphrase across apps, with a space of its own in each. It holds the accounts database (`earlybird-accounts`), each space's StarlingDB database (a `DatabaseObject` Durable Object) and the email binding. Each app's page calls Starling's routes at its own origin's `/api/`, which the app's Worker forwards here over a service binding, naming the app in the `earlybird-app` header (each app's `worker/index.ts`). It also answers at `sync.byearlybird.com`, which the iOS builds called ([web-apps](../../docs/decisions/web-apps.md)). See [starling-packages](../../docs/decisions/starling-packages.md).

- `src/index.ts`: the apps it serves, by ID, with their names, sign-in email addresses and any routes of their own, served beside Starling's. An app's ID names its spaces, so it never changes. A new app adds itself here and sends its ID in the header.
- `src/caldav.ts`: `POST /api/caldav`, the notebook's one route of its own. Starling refuses other methods and cross-site requests; it passes a `PROPFIND` or `REPORT` to iCloud's or Fastmail's CalDAV host for a signed-in user, since a browser can't reach them (no CORS) ([calendars](../../docs/decisions/calendars.md)). Only those hosts, over HTTPS; redirects are followed here, each checked against the list, so the user's `authorization` survives iCloud's move to the account's own host. Nothing is stored or logged. Tested in `src/caldav.test.ts`.
- `wrangler.jsonc`: production, and `development`, which `pnpm dev:sync` serves on port 8788 for the apps in development, printing sign-in codes instead of sending them.

```sh
pnpm dev:sync                           # migrate and serve the development Worker on port 8788
pnpm exec vp run --filter sync build    # type-check
pnpm exec vp run --filter sync release  # migrate and deploy production
pnpm exec vp run --filter sync types    # after changing bindings
```

Merging to `main` releases it (`.github/workflows/deploy.yml`). Apart from `/api/caldav`, its behavior is the server package's, tested there.
