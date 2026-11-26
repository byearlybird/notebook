# Engineering principles

Code is a liability. Before adding an abstraction, dependency, option, or test, ask whether it's worth what it costs to own. Prefer boring, obvious code that the next reader can understand without opening other files.

## Tooling

- Use exclusively ESM.
- Node (24 or later) runs the tooling. Vite+ (`vite-plus`, its CLI `vp`) builds, runs tests with Vitest, lints with Oxlint and formats with Oxfmt. Import Vitest's APIs from `vite-plus/test` and config helpers from `vite-plus`. Scripts run as `node <file>.ts`.
- pnpm manages the workspace. Run commands from the root: `pnpm test`, `pnpm <script>` (or `pnpm exec vp run --filter <package> <script>`), `pnpm --filter <package> add`, `pnpm dlx`. No npm, Bun, Jest, ESLint, Prettier or dotenv.
- Every package's tsconfig extends the root `tsconfig.base.json` ([typescript-and-lint](docs/decisions/typescript-and-lint.md)). Lint and format settings live in the root `vite.config.ts`. `pnpm check` runs format, lint and type checks; `pnpm check --fix` fixes what it can. The pre-commit hook runs `vp check --fix` on staged files; `VP_GIT_HOOKS=0` skips it.
- Before committing: `pnpm check`, `pnpm test`, `pnpm typecheck` and `pnpm build` all pass.

## Starling

Starling is the sync SDK the studio apps build on: a local-first database in SQLite, synced end-to-end encrypted through a relay on Cloudflare Workers. Apps build on three packages, private to this workspace ([starling-packages](docs/decisions/starling-packages.md)): `packages/starling-client` (`@byearlybird/starling-client`, the app side, in its webview: the database and its session's sign-in, encryption and local data), `packages/starling-react` (`@byearlybird/starling-react`, React bindings) and `packages/starling-server` (`@byearlybird/starling-server`, the Worker side: sign-in, key bundles and the relay). The database lives in `packages/starling-client/src/db/` and the relay in `packages/starling-server/src/relay/`; under them sits `packages/starling-protocol` (`@byearlybird/starling-protocol`, the wire format between the two). In the apps, records are a SQLite file that `plugins/tauri-plugin-sqlite` opens in the app's data directory, which the client reaches as `tauriStorage` ([tauri-apps](docs/decisions/tauri-apps.md)). Dependencies point one way: react → client → protocol ← server. The client uses the server only in tests, for its relay harness. Start with the [client README](packages/starling-client/README.md).

- The client's database compiles its reads and writes to SQL on a `Database` (`src/db/sqlite.ts`), which `tauriStorage` gives in the apps, `browserStorage` (SQLite's wasm in OPFS) in the notebook's web page, and `memoryStorage`, Node's own SQLite in memory, gives in tests ([sql-storage](docs/decisions/sql-storage.md)). No package is published.

- Starling serves the studio apps ([starling-packages](docs/decisions/starling-packages.md)): a public option or feature no studio app uses is dead weight, removed rather than kept for apps that might publish against it later. The exception is what lets an app already in use change without an SDK release, such as storage `names`. Breaking schema changes are not supported ([store-sync](docs/decisions/record-store.md)).
- The packages export TypeScript source with no build step, and apps depend on them with `workspace:*`, so each app's build type-checks this source under the app's tsconfig.
- The server is a Cloudflare Worker, `earlybird-sync` (`apps/sync`), shared by every app: one SQLite-backed Durable Object per space, holding its records, and accounts in one D1 database, `earlybird-accounts`. The Tauri apps call it at `sync.byearlybird.com` through Tauri's HTTP plugin, naming the app in the `earlybird-app` header, and each account has a space of its own in each app. `packages/starling-server/wrangler.jsonc` configures its test Worker, and `wrangler.relay-test.jsonc` the permissive relay Worker that Node sync tests run. The accounts D1 schema is `packages/starling-server/migrations/`. Run `pnpm types` after changing bindings.
- Worker code runs on workerd, so it uses Web and Workers APIs (Durable Object SQL, D1). Node-only code (scripts, Node-side tests) uses the standard library before packages.
- Tests sit beside the code as `<name>.test.ts`, or `<name>.test.tsx` with JSX, configured in the `test` block of each package's `vite.config.ts`. Tests named `<name>.worker.test.ts` run inside workerd through `@cloudflare/vitest-plugin`, in projects that set `fsModuleCache: false` since workerd can't read Vitest's module cache. Other tests run on Node, with happy-dom for `starling-react` and the client's session tests; the database's run on plain Node, with SQLite in memory. Node tests that need a relay import `@byearlybird/starling-server/test-utils`.
- Everything that syncs is encrypted end to end with the account's key; the relay refuses plaintext. A device comes by the key by unlocking it with the user's passphrase ([encryption](docs/decisions/encryption.md)).
- Follow [code-conventions](docs/decisions/code-conventions.md): code that can fail on bad input returns a `Result` from `@studio/utils` rather than throwing; unions carry a `kind` field and every `switch` over one ends with `default: return absurd(x)`; IDs and versions are branded types from `@byearlybird/starling-protocol/ids`, made only by their parsers and creators there.
- The root `vite.config.ts` turns off two React rules for `packages/starling-react`.
- Each package's README, and those of `src/db/` and `src/relay/`, list the requirements their modules meet; update them with behavior changes.

## Writing code

- Plain functions and plain data first; classes, factories, providers, or hooks only when a function can't do the job.
- Flat control flow: guard clauses, early returns, happy path at the bottom.
- Make side effects visible at the call site; pass dependencies explicitly, no hidden globals or singletons.
- Make invalid states unrepresentable: discriminated unions and explicit state machines over optional fields and boolean flags.
- Parse, don't validate: convert untrusted input into trusted types once, at the boundary.
- Precise names that carry units and meaning (`userId`, `expiresAtMs`).
- Declarative APIs and configuration as inspectable data over imperative setup sequences.
- Functional core, imperative shell: pure logic in the middle, I/O at the edges.
- Colocate things that change together; design features to be cleanly deletable.
- Rule of three: tolerate duplication twice, abstract on the third occurrence.
- Standard library before a dependency; if it's ~30 clear lines, don't install a package.
- Handle errors where something useful can be done, otherwise propagate. Never swallow errors or continue in a broken state. Messages should point at the cause.
- One purpose per change; no drive-by refactors mixed with behavior changes.

## Scrutinize (avoid when writing, flag when reviewing)

Each needs a present-day need, not a hypothetical one.

- Speculative abstraction: single-implementation base classes, plugin systems, unrequested config options.
- Indirection without payoff: forwarding wrappers, ceremonial layers, event buses for direct calls, barrel re-exports.
- Magic: decorators, reflection, proxies, auto-registration, functions that change behavior by argument shape.
- Poor state modeling: flag soup, "nullable but always set after init", stringly-typed statuses.
- Cleverness: dense one-liners, nested ternaries, `reduce` over a clearer loop, unprofiled perf tuning, type-level gymnastics.
- Escape hatches: `any`, unchecked casts, non-null assertions that paper over a modeling problem.
- Dependency creep and dead weight: packages for trivial tasks, dead or commented-out code, "just in case" handling.

## Tests

A test is a liability if it fails without something real being broken, or breaks during a behavior-preserving refactor.

- Write: behavioral tests through public interfaces; tricky logic (parsers, state machines, date math, sync/conflict resolution, money); regressions pinned to real bugs; integration tests at key boundaries; property tests for invariants. Keep them fast and deterministic.
- Avoid and suggest deleting: tests that mirror the implementation, mock-heavy tests that verify the mocks, unread snapshots, coverage padding, tests of the framework or of what the type system already enforces.
- Fix flaky tests or delete them; never add retries.

## Documentation and comments

Docs that drift from the code are worse than none. Code explains what and how; comments and docs explain why.

- Don't restate the code or the type signature. If code needs a comment to explain what it does, first improve names and structure.
- Do comment the non-obvious: reasoning, rejected alternatives, workarounds (link the upstream issue), invariants, preconditions, units, subtle ordering or race conditions.
- Document public API boundaries (exported library surfaces, wire protocols, schemas) where callers can't reasonably read the source.
- Keep docs beside the code they describe; prefer executable docs (tests, type-checked examples) over prose that can go stale.
- No commented-out code, authorship notes, or change history; that's what version control is for.
- TODOs must be actionable and tied to a ticket or a clear condition, or not written.
- Keep READMEs lean: what it is, how to run it, how to test it, where things live.
- Record significant architectural decisions as short, dated decision records in `docs/decisions/`, one per topic, rewritten in place when the decision changes.
- If an API needs extensive docs to use correctly, simplify the API.
- When editing code, update or delete any comments the change makes inaccurate.

## Product and scope

- Treat requirements as proposals with costs. Separate the user need from the proposed solution.
- When a request looks expensive for its value, propose the 80% version, make long-term costs visible, and suggest cheaper ways to learn first.
- Be skeptical of rarely used settings, "make it configurable" instead of a decision, and speculative data model commitments.
- Push back with alternatives and tradeoffs, never a bare "no". Once a decision is made, commit to it.

## Don't overcorrect

Simplicity is the means, not the goal.

- Don't dismiss clear near-term needs as YAGNI.
- Don't repeat boilerplate where a small, well-named abstraction is clearer.
- Don't cut tests until refactoring becomes scary.
- Don't push back reflexively.

## Code review

When reviewing code, use the `code-review-guidelines` skill.
