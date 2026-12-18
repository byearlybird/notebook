# 0007. Work that leaves the device runs on an anonymous, stateless Worker

- **Status:** Accepted
- **Date:** 2026-10-27

## Context

The apps are end-to-end encrypted: the sync server only ever holds ciphertext. Some features still need a server to see plaintext. A language model can't summarize a week of ciphertext, or pick an icon for a meal it can't read. The choice was between weakening the encryption, trusting a server with plaintext it can tie to a person, or sending the text somewhere that can't tell who sent it.

## Decision

We will send that work to a separate Worker, `apps/ai`, on its own origin, whose only binding is Workers AI: no sign-in, no storage and no logs. The apps call it without credentials, parse every reply before showing or saving it, and save results through the same encrypted path as typed data. Any new feature that must leave the device goes there under the same rules.

## Alternatives

- **A route in an app's own Worker or the sync server.** It would share a process and bindings with the accounts database, and turning its logs off would turn the sync server's off too. The separation is the privacy argument.
- **Anthropic's API.** Better at messy text, but zero data retention is arranged per organization through sales rather than set, and it adds a third party and a secret to the Worker.
- **A model on the device.** It keeps the text at home entirely, but the models a browser can run aren't up to summarizing messy writing, and the download is tens of megabytes. The right end state, not yet.

## Consequences

- Nothing ties a request to an account, and there is nowhere for the Worker to keep one. Cloudflare's Workers AI terms commit to zero data retention and no training for standard inference.
- Each model call is one function, so the provider can change in one place.
- Notebook text leaves the device only on a tap. Plates is the one exception: each new meal's name, and only the name, is sent in the background for an icon.
- Cloudflare's edge still sees the client's IP address, and Workers AI retains operational metadata such as token counts and timing.
- Nothing meters an anonymous caller beyond per-request caps. The origin allowlist turns away other sites' pages, not a client that leaves out the `Origin` header.
- A recap sends a whole week of notes at once.
- Nothing is reviewed before saving. A wrong result is edited or deleted like typed text.

## Revisit when

- A model that runs in the browser can summarize a week of notes at a download people would accept.
- The Worker is abused, which would need rate limiting that doesn't identify users.
- Workers AI's data-usage terms change.
