# Decisions

Why the repo is built the way it is, for Starling and the apps alike. Code and READMEs say what and how; these say why, and what was turned down.

- **One record per topic, kept current.** When a decision changes, rewrite its record and update the date; git keeps the history. Delete a record whose decision no longer holds.
- **Short:** the problem, the decision, its consequences, and the alternatives someone would plausibly propose again.
- **Link by file name,** such as `docs/decisions/encryption.md`, from the code that depends on the decision.

## Shared

- [code-conventions](code-conventions.md): `Result` for bad input, `kind` unions, exhaustive `switch`, branded types.
- [typescript-and-lint](typescript-and-lint.md): one base tsconfig, extensionless imports, separate type imports.

## Starling

- [record-store](record-store.md): one encrypted current value per record, versioned by the relay and written whole with compare-and-set; records kept as written, and no breaking schema changes.
- [own-database](own-database.md): our own database and sync client rather than Dexie.
- [sql-storage](sql-storage.md): the engine compiles to SQL over a `Database`, a file in the Tauri apps and Node's SQLite in memory in tests; no indexes, no `upgrade`.
- [accounts-and-spaces](accounts-and-spaces.md): emailed-code sign-in, one space per account.
- [cloudflare-runtime](cloudflare-runtime.md): a Durable Object per space, accounts in D1.
- [encryption](encryption.md): end-to-end encryption, with the key unlocked by a passphrase.
- [starling-packages](starling-packages.md): private workspace packages over a shared protocol.
- [schema-validation](schema-validation.md): local writes are checked against an own Standard Schema; pulled changes are not.

## Apps

- [ai-worker](ai-worker.md): work that has to leave the device runs anonymously and statelessly.
- [tauri-apps](tauri-apps.md): the notebook (macOS, iOS) and Plates (iOS) are Tauri apps; they sign in and sync through `earlybird-sync`, reached through Tauri's HTTP plugin, and records are a SQLite file the app's own plugin opens.
- [calendars](calendars.md): the notebook reads the device's calendars through EventKit, not pasted iCal links or accounts linked to it.
- [notebook-records](notebook-records.md): entries are records, filed under a day; recaps are their own records.
