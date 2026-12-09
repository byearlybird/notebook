# Decisions

Why the repo is built the way it is, for Starling and the apps alike. Code and READMEs say what and how; these say why, and what was turned down.

- **One record per topic, kept current.** When a decision changes, rewrite its record and update the date; git keeps the history. Delete a record whose decision no longer holds.
- **Short:** the problem, the decision, its consequences, and the alternatives someone would plausibly propose again.
- **Link by file name,** such as `docs/decisions/encryption.md`, from the code that depends on the decision.

## Shared

- [code-conventions](code-conventions.md): `Result` for bad input, `kind` unions, exhaustive `switch`, branded types.
- [typescript-and-lint](typescript-and-lint.md): one base tsconfig, extensionless imports, separate type imports.

## Starling

- [accounts-and-spaces](accounts-and-spaces.md): emailed-code sign-in, one space per account.
- [cloudflare-runtime](cloudflare-runtime.md): a Durable Object per space, holding its StarlingDB database; accounts in D1.
- [encryption](encryption.md): end-to-end encryption, with the key unlocked by a passphrase.
- [starling-packages](starling-packages.md): private workspace packages for the session and the server, with no database of their own.

## Apps

- [ai-worker](ai-worker.md): work that has to leave the device runs anonymously and statelessly.
- [tauri-apps](tauri-apps.md): the notebook and Plates are iOS apps built with Tauri, and the notebook also runs on the web; they sign in and sync through `earlybird-sync`, reached through Tauri's HTTP plugin.
- [plates-starlingdb](plates-starlingdb.md): Plates keeps its meals in a StarlingDB file in the webview's OPFS, through `@starlingdb/worker`, synced sealed with the account's key through `earlybird-sync`.
- [notebook-starlingdb](notebook-starlingdb.md): the notebook keeps its records in StarlingDB too, in both its builds, with every write a mutator in the database's worker.
- [calendars](calendars.md): the notebook drops the device's calendars for an iCloud or Fastmail account read over CalDAV, the same on iOS and the web.
- [notebook-records](notebook-records.md): entries are records, filed under a day; recaps are their own records.
