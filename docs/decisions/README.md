# Decisions

Why the repo is built the way it is, for Starling and the apps alike. Code and READMEs say what and how; these say why, and what was turned down.

- **One record per topic, kept current.** When a decision changes, rewrite its record and update the date; git keeps the history. Delete a record whose decision no longer holds.
- **Short:** the problem, the decision, its consequences, and the alternatives someone would plausibly propose again.
- **Link by file name,** such as `docs/decisions/encryption.md`, from the code that depends on the decision.

## Shared

- [code-conventions](code-conventions.md): `Result` for bad input, `kind` unions, exhaustive `switch`, branded types.
- [typescript-and-lint](typescript-and-lint.md): one base tsconfig, extensionless imports, separate type imports.

## Starling

- [sync-log](sync-log.md): one server-ordered log per space; records upgraded on read, epochs for breaking changes.
- [own-database](own-database.md): our own database and sync client rather than Dexie.
- [accounts-and-spaces](accounts-and-spaces.md): emailed-code sign-in, one space per account.
- [cloudflare-runtime](cloudflare-runtime.md): a Durable Object per space, accounts in D1.
- [encryption](encryption.md): end-to-end encryption, with the key brought by a provider.
- [compaction](compaction.md): clients fold the log into segments.
- [encrypted-files](encrypted-files.md): files as encrypted blobs in R2, apart from records.
- [starling-packages](starling-packages.md): private workspace packages over a shared protocol.
- [schema-validation](schema-validation.md): local writes are checked against an own Standard Schema; pulled changes are not; older shapes are the upgrade's.

## Apps

- [ai-worker](ai-worker.md): work that has to leave the device runs anonymously and statelessly.
- [notebook-records](notebook-records.md): entries are records, filed under a day; recaps are their own records.
