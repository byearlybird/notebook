# Engineering principles

Code is a liability. Before adding an abstraction, dependency, option, or test, ask whether it's worth what it costs to own. Prefer boring, obvious code that the next reader can understand without opening other files.

## Tooling

- Use exclusively ESM.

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
