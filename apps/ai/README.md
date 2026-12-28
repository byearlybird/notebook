# AI

`earlybird-ai`: the Worker behind the few features needing a model. It keeps no
data and no logs, and reads no session. Each app's Worker forwards its origin's
`/api/ai/` here.

`POST /api/ai/recap` takes `{ "text": "…" }` and sends the text to OpenAI. Its
shape is in [`@studio/contract`](../../packages/contract/README.md), and
`src/recap.ts` holds the prompt.

## Run it locally

Needs Bun 1.5 and Node 24, and `OPENAI_API_KEY=…` in `apps/ai/.dev.vars`. From
the repo root:

```sh
bun install
bun dev:ai         # serves on http://localhost:8789
bun test apps/ai   # against the Worker in workerd, without calling OpenAI
bun types          # after changing bindings
```

The Deploy workflow, started by hand, deploys it, once the Worker has its key:
`bunx wrangler secret put OPENAI_API_KEY`, run in `apps/ai`.
