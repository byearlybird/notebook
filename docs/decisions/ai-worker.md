# Work that leaves the device runs on the ai Worker, anonymously and statelessly

2026-10-27

The apps are end-to-end encrypted: the passphrase stays on the device, and the relay only ever holds ciphertext. Some features still need a server to see plaintext: a language model can't pull tasks and moods out of ciphertext (extraction) or summarize a week of it (recaps), and a browser can't read another site's page (recipe import), most calendars' feeds (calendar events) or a bank's transactions (bank sync), and whoever fetches either learns what's in it. Rather than weaken the encryption or trust a server with identified plaintext, that work goes to a service that can't tell who sent it and keeps nothing, and what comes back is saved by the client through the same encrypted path as typed data.

## Decision

- **A separate Worker, `apps/ai`, on its own origin (`ai.byearlybird.com`), one path per feature:** `/extract`, `/recap`, `/import`, `/calendar`, and `/simplefin/claim` and `/simplefin/accounts` for Budget's bank sync ([budget-bank-sync](budget-bank-sync.md)). Its only binding is Workers AI. With no account database, storage or Durable Object, there is nowhere to keep a request and nothing to tie one to a person. Workers Logs are off. New features that must leave the device go here, under the same rules, rather than into a second Worker with its own domain, deploy and Previews.
- **Requests carry no identity.** The apps call it with `credentials: "omit"` and a body of `{ text }` or `{ url }`. The Worker has no sign-in.
- **Workers AI, through the binding.** Cloudflare's Workers AI data-usage terms commit to zero data retention and no training for standard inference. The call is `env.AI.run` with JSON mode, in one function, so the provider can change in one place.
- **Import returns only the page's JSON-LD blocks,** never the page, so the route is no general proxy, and Meals reads them with the same schema.org parser it uses for pasted JSON. `/calendar` returns the feed unchanged, but only if it is an iCalendar file, for the same reason: the notebook needs every event, and reading them, with their time zones and repeats, belongs on the device. The SimpleFIN routes fetch only SimpleFIN Bridge's hosts, and return an account set or nothing.
- **The client is the boundary.** Every reply is parsed in the app with the `@studio/utils` parsers before anything is shown or saved ([code-conventions](code-conventions.md)), and a reply of the wrong shape is refused whole. Nothing is reviewed before saving; results are edited or deleted like typed ones.
- **It runs on request.** Text leaves the device only when someone taps the sparkle on a note or the recap slot for a week. Extraction sends one note; a recap sends a whole week, up to 690,000 characters (about as much as the model takes), so more of the notebook leaves at once. Calendars are the exception: once someone adds a calendar in Settings, the notebook sends its link on opening and every 15 minutes or so while open, for each calendar. What leaves is the link, a secret that reads the calendar, never the notebook's own text. The link syncs between devices like any record, encrypted end to end. Bank sync is the same: what leaves is the SimpleFIN access URL, when someone taps Sync now, and what comes back is the bank's transactions.

## What this doesn't hide

Cloudflare's edge sees the client IP on any request, as it does for the apps. Workers AI retains operational metadata (token counts, timing, request source). The origin allowlist turns away other sites' pages, not a client that leaves out the Origin header; nothing meters an anonymous caller beyond the per-request caps. `apps/ai/README.md` lists the caps and the exact promises.

## Not adopted

| Tried                                    | Why not                                                                                                                                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A route in an app's own Worker           | Shares a process and bindings with the accounts database, and turning its logs off turns the relay's off too. The separation is the privacy argument                                             |
| Vercel AI SDK with `workers-ai-provider` | Two or three dependencies (and Zod) for a call the binding makes in twenty lines. Worth revisiting if the provider needs to be swappable at runtime                                              |
| Anthropic's API                          | Better at messy text, but zero data retention is a sales-led, per-organization enablement rather than a setting, and it adds a third party and a secret to the Worker                            |
| A model on the device                    | Keeps the text at home entirely, but the models that run in a browser today aren't up to pulling tasks out of messy writing, and the download is tens of megabytes. The right end state, not yet |
| `recipe-scrapers` for import             | Reads more pages, but returns its own recipe shape, a second mapping beside schema.org, and brings cheerio and zod                                                                               |
