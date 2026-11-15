# ai

The Worker for the apps' work that has to leave the device, each feature on
its own path. It is a separate Worker, on its own origin, so that it can keep
nothing and know nothing about who asked.

- `POST /recap`, behind the recap slot between weeks in the notebook. It takes
  a week of notes, with how often each habit was done, as an outline and returns `{ summary }`: a short paragraph,
  under 70 words, on what the week held, written with Workers AI (Gemma 4 26B).
- `POST /icon`, behind the thumbnail on Plates' timeline. It takes a meal's
  name and returns `{ icon }`: the one of about thirty food icons that suits it
  best, picked by Workers AI's Clef Flash, a decision model that can only
  answer with one of the icons. Plates asks, while online, for each name it
  has no icon for yet.

```bash
pnpm dev:ai
```

Serves on port 8787. The AI binding always runs on Cloudflare, even in
development, so `wrangler login` is needed first and each request spends
neurons from the account's daily allowance. In development the notebook's
recaps and Plates' icons come here.

```bash
pnpm exec vp run --filter ai test   # the request parser
pnpm exec vp run --filter ai types  # regenerate worker-configuration.d.ts after editing wrangler.jsonc
pnpm exec vp run --filter ai release
```

It deploys to `ai.byearlybird.com` on every merge. The Tauri apps call
production, or `pnpm dev:ai` in development.

## What it promises

We never store what you send or anything that identifies you. Our AI provider
doesn't keep it either, and never trains on it.

- **It can't tell who you are.** There is no sign-in and no account database.
  The apps send their requests with `credentials: "omit"`, so the webview
  attaches no cookies and no auth header. The body is `{ text }` and nothing
  else.
- **It keeps nothing.** Its only binding is Workers AI: no KV, D1, R2 or
  Durable Object to write to. Workers Logs, which are on by default for a new
  Worker and retain request metadata for days, are off
  (`observability.enabled: false`), and the handler never logs the text.
- **The model keeps nothing.** Cloudflare's
  [Workers AI data-usage terms](https://developers.cloudflare.com/workers-ai/platform/data-usage/)
  commit to zero data retention and no training for standard inference, which
  is all this uses. Only operational metadata (token counts, timing, request
  source) is retained.
- **The replies are saved by the apps.** A recap goes back to the notebook,
  which saves it as the week's recap record through its normal path, encrypted
  and synced like typed data. Plates saves an icon the same way.

## What it doesn't

- Cloudflare's edge sees the client's IP address on every request, as it does
  for the notebook itself. Hiding that would need an oblivious relay.
- Nothing meters an anonymous caller. Caps bound what one request can cost (690,000
  characters to recap, a 200-character meal name), and
  the origin allowlist (the Tauri apps, and the notebook's and Plates' dev
  servers on localhost)
  refuses other sites' pages with a 403, since CORS alone only hides the reply.
  Anything that isn't a browser can leave out the Origin and send what it likes. Rate limiting that doesn't identify users is a follow-up.
- The model will sometimes be wrong. Nothing is reviewed before saving; a
  recap or an icon is replaced like any other.

## Where things live

- `src/index.ts`: the handler. Routing, CORS, the request's parse, the model calls, the reply.
- `src/origin.ts`: the CORS origin allowlist, shared by every feature.
- `src/text-request.ts`: the `{ text }` request parser, shared by every feature.
- `src/recap.ts`: recap's pure parts: its cap, the prompt, and the reply's
  JSON Schema.
- `src/meal-icon.ts`: the icons a meal can get and what food each stands for,
  and the question Clef Flash answers.
- `tests/`: the request parser.
