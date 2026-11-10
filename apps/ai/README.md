# ai

The Worker for the apps' work that has to leave the device, each feature on
its own path. It is a separate Worker, on its own origin, so that it can keep
nothing and know nothing about who asked.

- `POST /extract`, behind the sparkle in the notebook's note toolbar. It takes a
  note's unstructured text and returns the tasks in it, each written
  short, using Workers AI (Gemma 4 26B). A note over 600 characters also
  gets its key points, as notes.
- `POST /recap`, behind the recap slot between weeks in the notebook. It takes
  a week of notes, with how often each habit was done, as an outline and returns `{ summary }`: a short paragraph,
  under 70 words, on what the week held, written by the same model.
- `POST /icon`, behind the thumbnail on Plates' timeline. It takes a meal's
  name and returns `{ icon }`: the one of about thirty food icons that suits it
  best, picked by the same model. Plates asks, while online, for each name it
  has no icon for yet.
- `POST /import`, behind Meals' Import from a link. It takes `{ url }`, fetches
  that page, and returns only the page's JSON-LD blocks, which Meals searches
  for a schema.org Recipe. A browser can't fetch another site's page itself.
- `POST /calendar`, behind the notebook's calendar link. It takes `{ url }`, a
  calendar's private iCal link, fetches it, and returns the feed unchanged if
  it is an iCalendar file. The notebook reads the events itself. Most
  calendars' feeds can't be fetched by a browser.
- `POST /simplefin/claim` and `POST /simplefin/accounts`, behind Budget's bank
  sync. The first takes `{ token }`, a SimpleFIN setup token, claims it and
  returns `{ accessUrl }`; the second takes `{ accessUrl, startDate }` (Unix
  seconds) and returns SimpleFIN Bridge's account set unchanged, posted
  transactions only. Both fetch SimpleFIN Bridge's hosts and nothing else.

```bash
pnpm dev:ai
```

Serves on port 8787. The AI binding always runs on Cloudflare, even in
development, so `wrangler login` is needed first and each request spends
neurons from the account's daily allowance. `pnpm dev:notebook` points its
sparkle and calendar here.

```bash
pnpm exec vp run --filter ai test   # the request and origin parsers, the calendar check and capped reads
pnpm exec vp run --filter ai types  # regenerate worker-configuration.d.ts after editing wrangler.jsonc
pnpm exec vp run --filter ai release
```

It deploys to `ai.byearlybird.com` on every merge, like the apps. A pull
request that touches it gets a Preview, and the same PR's notebook and Meals
Previews are built to call that Preview rather than production (`VITE_AI_URL`, set in
`.github/workflows/preview.yml`).

## What it promises

- **It can't tell who you are.** There is no sign-in and no account database.
  The apps send their requests with `credentials: "omit"`, so the browser
  attaches no cookies and no auth header. The body is `{ text }` or `{ url }`
  and nothing else.
- **It keeps nothing.** Its only binding is Workers AI: no KV, D1, R2 or
  Durable Object to write to. Workers Logs, which are on by default for a new
  Worker and retain request metadata for days, are off
  (`observability.enabled: false`), and the handler never logs the text or the
  link.
- **The model keeps nothing.** Cloudflare's
  [Workers AI data-usage terms](https://developers.cloudflare.com/workers-ai/platform/data-usage/)
  commit to zero data retention and no training for standard inference, which
  is all this uses. Only operational metadata (token counts, timing, request
  source) is retained.
- **The page never comes back.** `/import` replies with the JSON-LD alone, and
  `/calendar` with an iCalendar file or nothing, so neither can serve as a
  general proxy, and the site sees a request from Cloudflare, not the person's
  address or browser.
- **The entries are saved by the notebook.** The reply goes back to the
  browser, which files the key points and tasks as children of the note they came
  from, written through the notebook's normal path, encrypted and synced like
  typed ones. The note itself is never changed. A recap is saved the same
  way, as the week's recap record.

## What it doesn't

- Cloudflare's edge sees the client's IP address on every request, as it does
  for the notebook itself. Hiding that would need an oblivious relay.
- Nothing meters an anonymous caller. Caps bound what one request can cost (8,000
  characters of text to extract from, 690,000 to recap, a 200-character meal name; a 2,048-character link, a 5 MB page or 10 MB calendar, and 10 seconds), and
  the origin allowlist (byearlybird.com and its subdomains, the notebook's,
  Meals' and Plates' per-PR Previews on workers.dev, and their and Budget's dev servers on localhost)
  refuses other sites' pages with a 403, since CORS alone only hides the reply.
  Anything that isn't a browser can leave out the Origin and send what it likes. Rate limiting that doesn't identify users is a follow-up.
- The recipe site sees which page was asked for, from Cloudflare's address,
  and keeps whatever its own logs keep. The calendar's host sees its feed
  fetched every 15 minutes or so while the notebook is open.
- The model is the judge of what counts as a key point or a task, and it will
  sometimes be wrong. Nothing is reviewed before saving; the entries are
  edited or deleted like any others.

## Where things live

- `src/index.ts`: the handler. Routing, CORS, the request's parse, the model call or page fetch, the reply.
- `src/origin.ts`: the CORS origin allowlist, shared by every feature.
- `src/extract.ts`: extraction's pure parts: the request parser, which kinds a
  text gets, the prompt, and the reply's JSON Schema.
- `src/recap.ts`: recap's pure parts: the request parser, the prompt, and the
  reply's JSON Schema.
- `src/meal-icon.ts`: the icons a meal can get and what food each stands for,
  the prompt, and the reply's JSON Schema.
- `src/import.ts`: page import's JSON-LD collector.
- `src/calendar.ts`: what counts as a calendar, read from a feed's first line.
- `src/simplefin.ts`: the SimpleFIN requests' parsers: the setup token's claim
  URL, the access URL split into a request with an Authorization header, and
  what counts as an account set.
- `src/url-request.ts`: the `{ url }` request parser, shared by import and
  calendar.
- `src/read-capped.ts`: reads a fetched body up to a size cap, and for a
  calendar stops at its first characters if they aren't one.
- `tests/`: the pure parts, through their exports.
