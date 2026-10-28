# Error and union conventions

2026-10-14

All code in the repo, Starling and the apps alike, follows four small conventions: a `Result` for failures on bad input, a `kind` field on every union, exhaustive `switch`es, and branded types for validated values that share a primitive type with values they must never be swapped for. There are no helper libraries, constructors or `match`. The helpers live in `@studio/utils`, which Starling shares with the apps; Starling's branded IDs live in `@byearlybird/starling-protocol/ids`.

## Result

Functions that can fail on bad input return a `Result` instead of throwing.

<!-- oxfmt 0.73.0 formats this union differently on macOS and Linux, so CI and local runs disagree -->
<!-- prettier-ignore -->
```ts
export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export const Ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const Err = <E>(error: E): Result<never, E> => ({ ok: false, error });
```

- **Use it for** parsing, decoding and validation: anything where the input, not the code, is wrong. Parse errors are one union, `ParseError`, and `describeParseError` turns one into a sentence, such as the one a 400 carries.
- **Parse by hand** with the parse helpers (`isRecord`, `parseString`, `parseOneOf`, …): a string union is an `as const` array, and its type is `(typeof VALUES)[number]`.
- **Chain steps with early returns:** `if (!x.ok) return x;`.
- **Declare return types,** so `Ok(otherResult)` nesting one result in another is a compile error.
- **Keep throwing for bugs,** for misuse of an API by its caller (an invalid collection definition or query), and for failures no caller can handle. `orThrow(result, what)` unwraps a `Result` where an `Err` is one of those, such as a malformed response from a server.
- **Boundaries turn an `Err` into a response or status.** A route handler refuses invalid input itself, so anything it throws is a 500; the sync loop reports a response that fails to parse as a failed attempt.

## Unions

Every union is told apart by a field named `kind`, with kebab-case values, stored and wire formats included. Types are written by hand, fields are `readonly`, and values are plain object literals. The one exception is a Starling collection's record type, inferred from its schema with `Infer<typeof schema>` so the shape is written once ([schema-validation](schema-validation.md)). A single case is named with `Extract<T, { kind: "…" }>`.

```ts
type AccountDialog =
  | { readonly kind: "closed" }
  | { readonly kind: "sign-in" }
  | { readonly kind: "sign-out"; readonly unsynced: "none" | "some" | "unknown" };
```

## Switch

Unions are handled with `switch` (or `if` for one or two cases), and every `switch` over one ends with `default: return absurd(x)`, so a new case fails the build until every `switch` handles it. A case that declares anything is wrapped in `{ }`, since all cases share one scope. Cases handled alike may fall through.

```ts
switch (error.kind) {
  case "invalid":
    return `Invalid ${error.label}`;
  case "too-small": {
    const floor = `at least ${error.min}`;
    return `${error.label} must be ${floor}`;
  }
  // …every other case
  default:
    return absurd(error);
}
```

## Branded types

IDs, log positions and other validated values that are easy to mix up carry a type-only brand, so a swap fails the build instead of corrupting data, or sync, silently.

```ts
export type EntryID = Branded<string, "EntryID">;

export function parseEntryID(value: unknown): Result<EntryID, ParseError> { … }
```

- **Each brand is cast in one place:** the module that defines it, in its parsers and the functions that make new values. Starling keeps every brand in `@byearlybird/starling-protocol/ids`. Anywhere else, a cast to a brand is a review flag.
- **Brands cost nothing at runtime.** Values stay plain strings and numbers in storage, JSON and RPC. Rows read back from SQL or IndexedDB carry the brands of what was written, by their types, without a cast.
- **Tests never cast.** They get branded values from the parsers, unwrapped with `orThrow`, or from `@byearlybird/starling-protocol/test-utils`, whose `spaceID("space-1")` and the like parse their input.

## Not adopted

| Tried                           | Why not                                                                                       |
| ------------------------------- | --------------------------------------------------------------------------------------------- |
| `gen` / `attempt` blocks        | One more idea to learn; early returns are as clear for the few steps our functions take       |
| `match` over unions             | `switch` already checks exhaustiveness, can `return` from the function, and costs no closures |
| Union constructors              | Object literals are as short and as strictly checked when the return type is declared         |
| Schema libraries (Valibot, Zod) | A new dependency for parsing alone                                                            |
| Brands on whole unions          | Every value must come from a constructor, and data from outside needs re-branding             |
