# ai API

The API for the few early bird features that need a language model: a weekly
recap for the notebook and an icon for a meal in Plates. It is built so it
can't tell who asked and keeps nothing.

Pick an icon for a meal, against a local server:

```sh
curl -X POST http://localhost:8787/icon \
  -H 'Content-Type: application/json' \
  -d '{"text":"Greek salad"}'
```

```json
{ "icon": "leaf" }
```

## Base URL

`https://ai.byearlybird.com`, on its own origin, apart from the apps and their
accounts. To host your own, it is a single Cloudflare Worker whose only
binding is Workers AI.

## Credentials

None, on purpose: there is no sign-in, no API key and no cookie, so a request
can't be tied to a person. A browser request must come from an allowed origin
(the apps' pages and their dev servers, in `src/origin.ts`); any other origin
gets a 403. That only stops other sites' pages, since a non-browser client can
leave the `Origin` header out.

## Reference

There is no OpenAPI spec; the API is two routes, each taking `{ "text": "…" }`:

- `POST /recap`: a week of notes in, `{ "summary": "…" }` out, under 70 words.
- `POST /icon`: a meal's name in, `{ "icon": "…" }` out, one of about thirty
  keys.

Pointers:

- **Errors:** JSON, `{ "error": "Origin not allowed" }`. 400 for a malformed
  body, 403 for the origin, 404 for anything else, and 502 with a `detail`
  when the model fails.
- **Rate limits:** none. Each request is capped instead: 690,000 characters to
  recap, 200 for a meal's name.
- **Pagination:** none.
- **Privacy:** [what it promises, and what it doesn't hide](https://github.com/byearlybird/studio/blob/main/apps/ai/docs/privacy.md).

## Versioning

The API is unversioned and has no deprecation policy. Its only clients are the
studio's apps, which live in the same repo and deploy on the same merge, so a
breaking change ships with the client change that needs it. Replies are parsed
by the apps before use, so a reply of the wrong shape is refused, not shown.

## Run it locally

Needs Node 24, pnpm and a Cloudflare account. From the repo root:

```sh
pnpm install
pnpm --filter ai exec wrangler login
pnpm dev:ai   # serves on http://localhost:8787
```

There is no database and nothing to migrate. The AI binding always runs on
Cloudflare, even in development, so each request spends neurons from the
account's daily allowance.

```sh
pnpm exec vp run --filter ai test    # the request parser
pnpm exec vp run --filter ai types   # after editing wrangler.jsonc
```

## Links

- Decision: [why a separate, anonymous Worker](https://github.com/byearlybird/studio/blob/main/docs/adr/0007-anonymous-stateless-ai-worker.md)
- [Workers AI data-usage terms](https://developers.cloudflare.com/workers-ai/platform/data-usage/)
- License: [MPL 2.0](https://github.com/byearlybird/studio/blob/main/LICENSE)
