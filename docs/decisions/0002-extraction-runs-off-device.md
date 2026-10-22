# Extraction runs off-device, anonymously and statelessly

2026-10-18

The notebook is end-to-end encrypted: the passphrase stays on the device, and the relay only ever holds ciphertext. Extraction asks a language model to pull the tasks and moods out of a note's text, and a model can't work on ciphertext. Rather than weaken the encryption or trust a server with identified plaintext, the parsing step is made anonymous and stateless: the text leaves the device once, to a service that can't tell who sent it and keeps nothing, and the entries it returns are saved by the client through the same encrypted path as typed ones.

## Design

- **A separate Worker, `apps/ai`, on its own origin (`ai.byearlybird.com/extract`).** Its only binding is Workers AI. With no account database, storage or Durable Object, there is nowhere to keep a request and nothing to tie one to a person. Workers Logs are off. Being its own deployable, the whole thing is a few files and can be deleted cleanly. Later AI features get their own paths on the same Worker, under the same rules.
- **The request carries no identity.** The notebook calls it with `credentials: "omit"` and a `{ text }` body. The Worker has no sign-in.
- **Workers AI, called through the binding.** Cloudflare's Workers AI data-usage terms commit to zero data retention and no training for standard inference. The call is `env.AI.run` with JSON mode, in one function, so the provider can change in one place.
- **The client is the boundary.** The model's reply is parsed in the notebook with the `@studio/utils` parsers before anything is shown or saved (decision 0001). A reply of the wrong shape is refused whole.
- **It works on a note, on request.** The text is an ordinary note, saved and encrypted as it's typed. The sparkle in the toolbar of a note with room beneath it (a top-level or second-level one) sends that note's text, and only then; the tasks and moods that come back (and, for a long note, its key points, as notes) are appended beneath it in one transaction through the notebook's own actions, so they are encrypted and synced exactly like typed ones. The note is never changed, so a failed request loses nothing. There is no review step: the entries are edited or deleted like any others.

## What this doesn't hide

Cloudflare's edge sees the client IP on any request, as it does for the notebook. Workers AI retains operational metadata (token counts, timing, request source). The origin allowlist turns away other sites' pages, not a client that leaves out the Origin header; nothing meters an anonymous caller beyond an 8,000-character cap.

## Not adopted

| Tried                                    | Why not                                                                                                                                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A route in the notebook Worker           | Shares a process and bindings with the accounts database, and turning its logs off turns the relay's off too. The separation is the privacy argument                                             |
| Vercel AI SDK with `workers-ai-provider` | Two or three dependencies (and Zod, which 0001 declined) for a call the binding makes in twenty lines. Worth revisiting if the provider needs to be swappable at runtime                         |
| Anthropic's API                          | Better at messy text, but zero data retention is a sales-led, per-organization enablement rather than a setting, and it adds a third party and a secret to the Worker                            |
| A model on the device                    | Keeps the text at home entirely, but the models that run in a browser today aren't up to pulling tasks out of messy writing, and the download is tens of megabytes. The right end state, not yet |
