# Work that leaves the device runs on the ai Worker, anonymously and statelessly

2026-10-27

The apps are end-to-end encrypted: the passphrase stays on the device, and the relay only ever holds ciphertext. Some features still need a server to see plaintext: a language model can't summarize a week of ciphertext (recaps) or pick an icon for a meal it can't read (Plates' thumbnails). Rather than weaken the encryption or trust a server with identified plaintext, that work goes to a service that can't tell who sent it and keeps nothing, and what comes back is saved by the client through the same encrypted path as typed data.

## Decision

- **A separate Worker, `apps/ai`, on its own origin (`ai.byearlybird.com`), one path per feature:** `/recap` and `/icon`. Its only binding is Workers AI. With no account database, storage or Durable Object, there is nowhere to keep a request and nothing to tie one to a person. Workers Logs are off. New features that must leave the device go here, under the same rules, rather than into a second Worker with its own domain and deploy.
- **Requests carry no identity.** The apps call it with `credentials: "omit"` and a body of `{ text }`. The Worker has no sign-in.
- **Workers AI, through the binding.** Cloudflare's Workers AI data-usage terms commit to zero data retention and no training for standard inference. Recaps are written by Gemma 4 through `env.AI.run` with JSON mode, in one function, so that provider can change in one place.
- **Icons are picked by Clef Flash** (2026-11-14), Cloudflare's decision model, rather than by Gemma 4 in JSON mode. Picking an icon is a choice among fixed keys, which is what Clef Flash does: it can only answer with one of them, so no reply can be off the list, cut short or looping, and it bills input only. It can't write prose, and its 24,576-token context is far short of a week, so recaps stay on Gemma 4. That makes two model calls of different shapes; each is one function.
- **Calendars no longer come through it** (2026-11-12). The web notebook could not read most calendars' feeds, whose hosts send no CORS headers, so a `/calendar` route fetched each and passed it back, only if it was an iCalendar file. The Tauri notebook fetches feeds itself ([tauri-apps](tauri-apps.md)), and the route was removed.
- **Extraction was removed** (2026-11-13). A `/extract` route, behind a sparkle on a note, pulled its tasks and key points out and filed them beneath it. It wasn't useful enough to keep.
- **The client is the boundary.** Every reply is parsed in the app with the `@studio/utils` parsers before anything is shown or saved ([code-conventions](code-conventions.md)), and a reply of the wrong shape is refused whole. Nothing is reviewed before saving; results are edited or deleted like typed ones.
- **It runs on request.** Notebook text leaves the device only when someone taps the recap slot for a week. A recap sends a whole week, up to 690,000 characters (about as much as the model takes), so more of the notebook leaves at once. A calendar's link never reaches the Worker: the notebook fetches each feed from its own host ([tauri-apps](tauri-apps.md)). Plates' icons are the one case where a person's own words leave without a tap: each meal's name, and only its name, goes to `/icon` in the background, once per name, since a name eaten before reuses its icon on the device. The first time a device with meals logged before icons opens the app, that is every distinct name in its history, one request each. A dish's name with no account, time or rating attached was judged worth an icon nobody has to ask for.

## What this doesn't hide

Cloudflare's edge sees the client IP on any request, as it does for the apps. Workers AI retains operational metadata (token counts, timing, request source). The origin allowlist turns away other sites' pages, not a client that leaves out the Origin header; nothing meters an anonymous caller beyond the per-request caps. `apps/ai/README.md` lists the caps and the exact promises.

## Not adopted

| Tried                                    | Why not                                                                                                                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A route in an app's own Worker           | Shares a process and bindings with the accounts database, and turning its logs off turns the relay's off too. The separation is the privacy argument                                    |
| Vercel AI SDK with `workers-ai-provider` | Two or three dependencies (and Zod) for a call the binding makes in twenty lines. Worth revisiting if the provider needs to be swappable at runtime                                     |
| Anthropic's API                          | Better at messy text, but zero data retention is a sales-led, per-organization enablement rather than a setting, and it adds a third party and a secret to the Worker                   |
| A model on the device                    | Keeps the text at home entirely, but the models that run in a browser today aren't up to summarizing messy writing, and the download is tens of megabytes. The right end state, not yet |
