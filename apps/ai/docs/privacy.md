# What the ai Worker promises

We never store what you send or anything that identifies you. Our AI provider
doesn't keep it either, and never trains on it. Paths are relative to `apps/ai`.

- **It can't tell who you are.** There is no sign-in and no account database.
  The apps send their requests with `credentials: "omit"`, so the browser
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
  the origin allowlist (the notebook's and Plates' pages, and their dev
  servers on localhost)
  refuses other sites' pages with a 403, since CORS alone only hides the reply.
  Anything that isn't a browser can leave out the Origin and send what it likes. Rate limiting that doesn't identify users is a follow-up.
- The model will sometimes be wrong. Nothing is reviewed before saving; a
  recap or an icon is replaced like any other.
