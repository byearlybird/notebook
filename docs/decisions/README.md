# Decisions

Why the repo is built the way it is, for Starling and the apps alike. Code and READMEs say what and how; these say why, and what was turned down.

- **One record per topic, kept current.** When a decision changes, rewrite its record and update the date; git keeps the history. Delete a record whose decision no longer holds.
- **Short:** the problem, the decision, its consequences, and the alternatives someone would plausibly propose again.
- **Link by file name,** such as `docs/decisions/encryption.md`, from the code that depends on the decision.

## Shared

- [code-conventions](code-conventions.md): `Result` for bad input, `kind` unions, exhaustive `switch`, branded types.
- [typescript-and-lint](typescript-and-lint.md): one base tsconfig, extensionless imports, separate type imports.

## Starling

- [record-store](record-store.md): one encrypted current value per record, versioned by the relay and written whole with compare-and-set; records kept as written, epochs for breaking changes.
- [own-database](own-database.md): our own database and sync client rather than Dexie.
- [sql-storage](sql-storage.md): the engine compiles to SQL over `@byearlybird/sqlite`; no indexes, no `upgrade`.
- [accounts-and-spaces](accounts-and-spaces.md): emailed-code sign-in, one space per account.
- [cloudflare-runtime](cloudflare-runtime.md): a Durable Object per space, accounts in D1.
- [encryption](encryption.md): end-to-end encryption, with the key unlocked by a passphrase.
- [starling-packages](starling-packages.md): private workspace packages over a shared protocol.
- [sqlite-package](sqlite-package.md): `@byearlybird/sqlite`, published; SQLite's own wasm in OPFS, one owner tab, WAL always.
- [schema-validation](schema-validation.md): local writes are checked against an own Standard Schema; pulled changes are not.

## Apps

- [ai-worker](ai-worker.md): work that has to leave the device runs anonymously and statelessly.
- [notebook-records](notebook-records.md): entries are records, edited as one Lexical document a day and filed under a day; recaps are their own records.
- [budget-model](budget-model.md): only facts are stored, totals computed on read; milliunits; one assignment per category per month.
- [budget-bank-sync](budget-bank-sync.md): SimpleFIN Bridge through the ai Worker; the access URL syncs encrypted; imported IDs made from the bank's.
