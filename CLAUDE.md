# Early Bird Studio

A Bun workspace of private, installable web apps (today just `apps/notebook`) and what they share: sign-in and end-to-end encrypted sync through Starling (`packages/starling-client` and the Worker in `apps/api`), the Worker behind the few AI features (`apps/ai`), the API contract between them (`packages/contract`), and shared code in `packages/app` and `packages/utils`. Each app encrypts its records' private fields itself, before StarlingDB stores them, and lists them (`PRIVATE_FIELDS` in `apps/notebook/src/records.ts`): the server can read every field not listed, so list a new one that holds what a person wrote.

Code is a liability. Before adding an abstraction, dependency, option, or test, ask whether it's worth what it costs to own. Prefer boring, obvious code that the next reader can understand without opening other files. Simplicity is the means, not the goal: a clear near-term need, or a small well-named abstraction that replaces repeated boilerplate, is worth its cost.

## Tooling

- Use exclusively ESM.
- Bun installs packages, lints, formats, type-checks, runs tests, and builds and serves the notebook. Wrangler runs on Node (24 or later). Scripts run as `bun <file>.ts`.
- Run commands from the root: `bun <script>`, `bun run --filter <package> <script>`, `bun add --filter <package>`, `bunx`. No npm, pnpm, Vite, Vitest, Jest, ESLint, Prettier or dotenv.
- `bun run test` runs every test; plain `bun test` leaves out `apps/api`'s, which need the setup in that folder's `bunfig.toml`.
- `bun check` runs format, lint and type checks; `bun fix` fixes what it can. The pre-commit hook in `.githooks` does so for staged files; `git commit --no-verify` skips it.
- Before committing: `bun check`, `bun run test` and `bun run build` all pass.

## Skills

- Writing or reviewing TypeScript: `writing-typescript`.
- Styling a component: `styling-components`.
- Committing: `writing-commits`. commitlint rejects a subject that isn't a conventional commit.
- Reviewing code: `code-review-guidelines`.

## Writing code

- Colocate things that change together; design features to be cleanly deletable.
- Standard library before a dependency; if it's ~30 clear lines, don't install a package.
- One purpose per change, so a behavior change is never hidden inside a refactor.
- An expected failure other than bad input, such as a refused request, returns a `Result` from `@studio/utils` rather than throwing. Unions carry a `kind` field and every `switch` over one ends with `default: return absurd(x)`.
- Parse input where it enters from outside: requests, responses, third-party replies, backup files and URLs. Trust it after that; IDs are plain strings. Call a `zod/mini` schema's `safeParse`, or `parse` where a failure should throw, and infer the type from the schema. Data that never crosses a boundary needs only a type.

## Tests

A test earns its place when it fails only if something real is broken, and survives a behavior-preserving refactor.

- Write behavioral tests through public interfaces, tests of tricky logic (parsers, state machines, date math, sync and conflict resolution, money), regressions pinned to real bugs, integration tests at key boundaries, and property tests for invariants. Keep them fast and deterministic.
- Suggest deleting tests that fail that bar: ones that mirror the implementation, verify their own mocks, or test the framework or the type system. Keep enough that refactoring stays safe.
- Fix a flaky test or delete it; a retry hides the cause.

## Documentation

Docs that drift from the code are worse than none, so keep them few and beside the code they describe.

- Document public API boundaries (exported library surfaces, wire protocols, schemas) where callers can't reasonably read the source. If an API needs extensive docs to use correctly, simplify the API.
- Prefer executable docs (tests, type-checked examples) to prose that can go stale.
- Keep READMEs lean: what it is, how to run it, how to test it, where things live.

## Product and scope

- Treat requirements as proposals with costs. Separate the user need from the proposed solution.
- When a request looks expensive for its value, say so with alternatives and tradeoffs: propose the 80% version, make long-term costs visible, and suggest cheaper ways to learn first. When it doesn't, just do it.
- Be skeptical of rarely used settings, "make it configurable" instead of a decision, and speculative data model commitments.
- Once a decision is made, commit to it.
