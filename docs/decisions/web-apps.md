# The notebook and Plates are web apps

2026-12-08

Both began as installable web apps served by their Workers. From 2026-11-11 to 2026-12-08 they were Tauri 2 apps for iOS: the same React page, bundled into an app and shown in the system webview, with the notebook's page also on the web from 2026-11-25. By December nothing they did still needed the shell: records had moved to StarlingDB in OPFS, which a browser has too, and calendars to CalDAV through the server. What the shell still gave was haptics and a keyboard with no accessory bar, for a Rust and Xcode build, TestFlight releases and a second way to reach the server. Nobody but their author used the apps, so they moved in one step.

## Decision

- **Each app is a page its own Worker serves**, `earlybird-notebook` at `notebook.byearlybird.com` and `earlybird-plates` at `plates.byearlybird.com` (`apps/<app>/wrangler.jsonc`). The Worker serves the Vite build and hands `/api/` to `earlybird-sync` over a service binding, setting the `earlybird-app` header (`worker/index.ts`).
- **The page calls `earlybird-sync` on its own origin.** Being same-origin, the page's `fetch` carries the session cookie and passes the server's cross-site check, with no CORS and no token a script could read. `openSession` takes this as `server: { url, fetch }` (each app's `src/client.ts`).
- **The page installs to a home screen and opens offline.** `vite-plugin-pwa` generates the manifest and a Workbox service worker that keeps every file of the build, StarlingDB's wasm included. A new version waits for the user: `registerServiceWorker` in `@studio/app` looks for one hourly and on coming back to the foreground, and `UpdatePrompt` asks before reloading into it.
- **Records are a StarlingDB file in the origin's OPFS** ([plates-starlingdb](plates-starlingdb.md), [notebook-starlingdb](notebook-starlingdb.md)), synced through `earlybird-sync`'s `database/sync` route.
- **Sync polls; there is no change feed.** StarlingDB's client polls every five seconds. A page on its own origin could open a WebSocket that carries the session cookie, which the Tauri apps could not, but the server has no such route today.
- **The page's content security policy admits its own files and little else** (`public/_headers`). Scripts, fonts and images load only from the origin, and the page connects only to its own `/api/` and the ai Worker, so an injected script could not load code from elsewhere. `'wasm-unsafe-eval'` lets it compile StarlingDB.
- **The ai Worker is called from the page**, with no credentials ([ai-worker](ai-worker.md)). Its origin allowlist admits the two pages' origins and their dev servers.
- **Every merge to `main` deploys both pages** (`.github/workflows/deploy.yml`), with `earlybird-sync`: a page left on an older build would call routes the server no longer has.
- **In development `earlybird-sync` runs on its own dev server**: `pnpm dev:sync` serves `apps/sync`'s `development` environment on port 8788, and each app's Vite dev server proxies `/api/` to it, as the Worker forwards it in production.

## Consequences

- The records, key and session are in the browser's storage for the page's origin. A browser may clear it. Safari clears a site's data after seven days without a visit; a page added to the home screen is exempt, so the apps are meant to be installed. What had synced comes back on signing in and unlocking; what had not is lost.
- A home-screen app has its own storage, apart from the same site in Safari, so signing in happens once in each.
- No haptics: iOS gives a web page none. The keyboard shows Safari's accessory bar.
- Updates ship on merge, with no build to upload or review to wait for.
- The dev server runs no service worker, so offline and install behaviour are tested against a build.
- `earlybird-sync` still answers at `sync.byearlybird.com`, which the iOS builds called. Nothing in the repo uses that address now; the route goes once no such build is in use.
- The iOS apps' listings in App Store Connect, the API key that uploaded them and its secrets in GitHub are removed by hand. Meals or notes written signed out in an iOS build stay there until exported and imported into the page.

## Not adopted

| Tried                                        | Why not                                                                                                                                            |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tauri iOS apps                               | Shipped from 2026-11-11 to 2026-12-08. A Rust and Xcode build, TestFlight, capabilities and plugins of our own, for haptics and a plainer keyboard |
| Keeping the iOS apps beside the pages        | Two ways to reach the server to keep working and test, and a `platform` split in each app                                                          |
| A native shell that loads the app's website  | It is the web app in a frame, and the first launch needs a network: no gain worth a native build                                                   |
| Calling `sync.byearlybird.com` from the page | A cross-origin request: CORS on every route, and WebKit withholds the cookie. The app's own Worker forwarding `/api/` needs neither                |
| Per-PR previews of the pages                 | A preview origin has its own records and no session, and the server refuses cross-site writes. A test build syncs with production or a dev server  |
