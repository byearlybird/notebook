# 0009. Result for bad input, `kind` unions and branded IDs, with no helper libraries

- **Status:** Accepted
- **Date:** 2026-10-14

## Context

Starling and the apps take untrusted input at many boundaries: request bodies, stored records, backup files and model replies. Sync code passes around several kinds of ID that are all strings, where a swap corrupts data silently. A thrown exception for bad input appears in no type, so nothing makes a caller handle it.

## Decision

We will return a `Result` from code that can fail on bad input, and throw only for bugs, misuse and failures no caller can handle. Every union is told apart by a `kind` field and handled with a `switch` that ends in `absurd`, and IDs and other easily swapped values carry a type-only brand made only by their parsers and creators. All of it is written by hand over the small helpers in `@studio/utils`, whose [conventions](../../packages/utils/docs/conventions.md) list the rules.

## Alternatives

- **Schema libraries such as Zod or Valibot.** A dependency in every package, for parsing alone.
- **`match` helpers and union constructors.** `switch` already checks exhaustiveness, can `return` from the function and costs no closures. Object literals are as short as constructors and as strictly checked when the return type is declared.
- **`gen` or `attempt` blocks to chain results.** One more idea to learn. Early returns are as clear for the few steps our functions take.
- **Brands on whole unions.** Every value would have to come from a constructor, and data from outside would need re-branding.

## Consequences

- A new union case fails the build until every `switch` handles it, and a swapped ID fails the build instead of corrupting data.
- Brands cost nothing at runtime. Values stay plain strings and numbers in storage, JSON and RPC.
- Anything a route handler throws is a bug, since it refuses invalid input itself.
- Every stored or wire type has a hand-written parser to keep in step with it, which is more code than a schema would be.
- `kind` values are part of stored and wire formats, so renaming one is a format change.
- The rules hold by review, not by a library: a cast to a brand outside its defining module is a review flag.

## Revisit when

- Hand-written parsers become a real share of the code or of its bugs.
- A schema library becomes a dependency for another reason.
