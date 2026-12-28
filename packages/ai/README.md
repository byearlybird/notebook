# @studio/ai

The few features needing a model. It isn't a server of its own: each app's
server passes its `/api/ai/` to what `createAI` returns. It keeps no data, logs
none of the text it's sent, and reads no session.

`POST /api/ai/recap` takes `{ "text": "…" }` and sends the text to OpenAI. Its
shape is in [`@studio/contract`](../contract/README.md), and
`src/recap.ts` holds the prompt.

```sh
bun test packages/ai   # without calling OpenAI
```
