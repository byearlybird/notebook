# Conventions

All code in the workspace follows these
([ADR 0009](../../../docs/adr/0009-result-kind-unions-and-branded-ids.md)).

**Result**

- Return a `Result` where the input, not the code, can be wrong: parsing,
  decoding and validation. Parse errors are one union, `ParseError`, and
  `describeParseError` turns one into a sentence, such as the one a 400 carries.
- Parse by hand with the parse helpers (`isRecord`, `parseString`,
  `parseOneOf`, …). A string union is an `as const` array, and its type is
  `(typeof VALUES)[number]`.
- Chain steps with early returns: `if (!x.ok) return x;`.
- Declare return types, so `Ok(otherResult)` nesting one result in another is a
  compile error.
- Keep throwing for bugs, for misuse of an API by its caller, and for failures
  no caller can handle. `orThrow(result, what)` unwraps a `Result` where an
  `Err` is one of those, such as a malformed response from a server.
- A boundary turns an `Err` into a response or status. A route handler refuses
  invalid input itself, so anything it throws is a 500.

**Unions and `switch`**

- Every union is told apart by a field named `kind`, with kebab-case values,
  stored and wire formats included. Types are written by hand, fields are
  `readonly`, and values are plain object literals. Name a single case with
  `Extract<T, { kind: "…" }>`.
- Handle a union with `switch`, or `if` for one or two cases. Every `switch`
  over one ends with `default: return absurd(x)`, so a new case fails the build
  until it is handled.
- Wrap a case that declares anything in `{ }`, since all cases share one scope.
  Cases handled alike may fall through.

**Branded types**

- IDs, versions and other validated values that are easy to mix up are
  `Branded<string, "EntryID">` and the like, with a parser that returns a
  `Result`.
- A brand is cast in one place: the module that defines it, in its parsers and
  the functions that make new values. Starling keeps every brand in
  `@byearlybird/starling-protocol/ids`. A cast anywhere else is a review flag.
- Rows read back from storage carry the brands of what was written, by their
  types, without a cast.
- Tests never cast. They get branded values from the parsers, unwrapped with
  `orThrow`, or from `@byearlybird/starling-protocol/test-utils`.
