# TypeScript Best Practices

TypeScript coding standards that lean on the compiler rather than on discipline. Types describe what is actually known, expected failures appear in return types instead of being thrown past their callers, and module boundaries are written out explicitly so a package's surface is readable.

Version 1.0.0 — byearlybird, August 2026

---

# 1. Type Safety (CRITICAL)

## Prefer unknown Over any

`any` does not describe a value — it switches the checker off for every
expression that value touches, and the effect spreads through whatever it is
assigned to. `unknown` describes the same absence of knowledge without giving
up anything: it accepts any value, and forces a narrowing check before use.

Reach for it at the edges — parsed JSON, `catch` bindings, values crossing a
process boundary — which is exactly where `any` is most tempting and most
costly.

**Incorrect:**

```ts
function processInput(data: any): string {
  return data.trim();
}
```

`data.trim()` compiles against a number, `null`, or an object with no such
method, and the return type is a lie the caller will believe.

**Correct:**

```ts
function processInput(data: unknown): string {
  if (typeof data === "string") return data;
  if (typeof data === "number") return String(data);
  throw new Error("Unsupported type");
}
```

Each branch narrows before it acts, and the unhandled case is visible rather
than implicit.

When a value is genuinely unconstrained but must be passed along untouched,
`unknown` still works — it only blocks *access*, not assignment or forwarding.

---

## Narrow With Type Guards, Not Assertions

`as` is not a conversion. It is an assertion that you know better than the
checker, and it is never revalidated — if the shape changes, or the input was
never that shape to begin with, the failure surfaces somewhere else entirely,
with a stack trace that does not point here.

A type guard makes the same claim, but pays for it with a runtime check the
compiler can then rely on.

**Incorrect:**

```ts
const config = JSON.parse(input) as Config;
console.log(config.mode.toUpperCase());
```

`JSON.parse` returns `any`; the assertion just renames it. A malformed input
fails at `.toUpperCase()`, far from the parse.

**Correct:**

```ts
function isConfig(value: unknown): value is Config {
  return (
    typeof value === "object" &&
    value !== null &&
    "mode" in value &&
    typeof (value as { mode: unknown }).mode === "string"
  );
}

const parsed: unknown = JSON.parse(input);
if (!isConfig(parsed)) throw new Error("Invalid config");
console.log(parsed.mode.toUpperCase());
```

The narrowing survives into the rest of the block, and the error names the real
problem at the point it occurs.

The one `as` inside the guard is contained and conventional — a guard's whole
job is to be the single place the claim is checked.

---

## Annotate Return Types On Exported Functions

Inference is excellent inside a module and wrong at its boundary. An inferred
export type is whatever the body happens to produce today, so an unrelated edit
can silently widen or change the contract every consumer compiles against, and
the error appears in their file rather than yours.

An annotation turns that into a local error at the point of the change.

**Incorrect:**

```ts
export function calculateTotal(items: Item[]) {
  return items.reduce((sum, item) => sum + item.price, 0);
}
```

Add one early return of `null` and the export becomes `number | null` with no
diff at the signature — every call site inherits the change.

**Correct:**

```ts
export function calculateTotal(items: Item[]): number {
  return items.reduce((sum, item) => sum + item.price, 0);
}
```

The same edit now fails here, in the function that caused it.

This applies to exports. Inside a module, let inference do its job — annotating
every local is noise, and locals have no consumers to protect.

**React components are exempt.** A component's return type is inferred reliably
from its JSX, the useful annotation (`ReactElement | null`) says nothing a
reader did not already know from the `return`, and no component in this
workspace carries one. Annotate a component only when it returns something
other than JSX, or when the union of its returns is genuinely surprising.

```tsx
// Not a violation, despite being an exported function.
export function EntryRow({ content, editing }: EntryRowProps) {
  return <li>{content.text}</li>;
}
```

The rule is aimed at exported *functions* — the ones whose return values other
modules compute with.

---

## Use const Assertions For Literal Values

TypeScript widens literals in object properties by default: `mode: "production"`
becomes `string`. That is the right default for values you intend to reassign,
and the wrong one for a configuration table, a lookup map, or anything a union
type is supposed to be derived from.

`as const` keeps the literals, and makes the object deeply immutable as a
side effect.

**Incorrect:**

```ts
const CONFIG = {
  mode: "production",
  version: 1,
};

type Mode = (typeof CONFIG)["mode"]; // string
```

`Mode` is `string`, so it constrains nothing — a typo passes.

**Correct:**

```ts
const CONFIG = {
  mode: "production",
  version: 1,
} as const;

type Mode = (typeof CONFIG)["mode"]; // "production"
```

The type now carries the actual value, so it can seed a union and reject
anything else.

`satisfies` composes with this when you want a shape checked *and* the literals
kept: `{ ... } as const satisfies Record<string, Setting>`.

---

## Prefer String Literal Unions To Enums

A union of string literals is a type and nothing else — it compiles to nothing,
narrows in a `switch`, and reads at the call site as the value it is. `enum` is
a runtime object that survives into the bundle, and a *numeric* enum is worse
than useless as a constraint: its type accepts arbitrary numbers, and its values
are meaningless in a log or on the wire.

Enums are also not erasable syntax, so this workspace rejects them outright:
`erasableSyntaxOnly` is enabled in `tsconfig.base.json`, and an `enum`
declaration is a compile error before any of the above applies.

**Incorrect:**

```ts
enum Status {
  Incomplete,
  Complete,
}

function setStatus(status: Status) {}
setStatus(7); // compiles
```

**Correct:**

```ts
type Status = "incomplete" | "complete";

function setStatus(status: Status) {}
setStatus("done"); // Error: not assignable to Status
```

Exhaustiveness works the same way in a `switch`, and the value that reaches a
log or an API is the word rather than `0`.

When you also need the values at runtime, an `as const` object gives you both:
`const STATUS = { ... } as const` plus
`type Status = (typeof STATUS)[keyof typeof STATUS]`. See
`types-const-assertions`.

---

# 2. Error Handling (HIGH)

## Return A Result For Expected Failures

A thrown error is invisible to the type system. Nothing in a signature says a
function can fail, nothing forces a caller to handle it, and `try`/`catch`
binds `unknown`, so the handler starts by re-discovering what it caught.

For failures that are part of normal operation — parsing user input, validating
a form, a lookup that may miss — put the failure in the return type. The caller
then cannot reach the value without acknowledging the alternative.

**Incorrect:**

```ts
function parseConfig(input: string): Config {
  const data = JSON.parse(input);
  if (!isValidConfig(data)) throw new ValidationError("Invalid config", "root", "INVALID_FORMAT");
  return data;
}

const config = parseConfig(input); // nothing suggests this can fail
```

**Correct:**

```ts
type Result<T, E = Error> = { success: true; value: T } | { success: false; error: E };

function parseConfig(input: string): Result<Config, ValidationError> {
  try {
    const data: unknown = JSON.parse(input);
    if (!isValidConfig(data)) {
      return {
        success: false,
        error: new ValidationError("Invalid config", "root", "INVALID_FORMAT"),
      };
    }
    return { success: true, value: data };
  } catch {
    return { success: false, error: new ValidationError("Parse failed", "root", "PARSE_ERROR") };
  }
}

const result = parseConfig(input);
if (!result.success) return render(result.error);
use(result.value);
```

The discriminant makes `result.value` unreachable until `success` is checked,
and the error type is known without inspecting a `catch` binding.

This is not an argument against `throw`. Reserve it for the genuinely
exceptional — a broken invariant, a misconfigured environment — where there is
no sensible local recovery and unwinding to a boundary is the right outcome.

---

## Give Errors A Class And Fields

`throw new Error(\`Invalid \${field}\`)` records what happened only in prose. A
handler that needs to react — highlight a field, retry, map to a status code —
has to parse the message back apart, which breaks the moment the wording
changes.

A subclass carries the structured facts alongside the message, and gives
`instanceof` something to narrow on.

**Incorrect:**

```ts
throw new Error(`Validation failed on ${field}: invalid format`);
```

```ts
catch (error) {
  if (error instanceof Error && error.message.includes("invalid format")) {
    // string matching as control flow
  }
}
```

**Correct:**

```ts
class ValidationError extends Error {
  field: string;
  code: string;

  constructor(message: string, field: string, code: string) {
    super(message);
    this.name = "ValidationError";
    this.field = field;
    this.code = code;
  }
}
```

```ts
catch (error) {
  if (error instanceof ValidationError) {
    highlight(error.field); // narrowed; field and code are typed
  }
}
```

Declare the fields and assign them in the body. TypeScript's parameter-property
shorthand (`constructor(public field: string)`) is more compact, but it is not
erasable syntax, so it is a compile error under this workspace's
`erasableSyntaxOnly`.

Set `name` explicitly — it is what appears in a stack trace and in most
logging output, and it does not follow from the class name on its own.

A `code` field is worth including from the start. It is the part you can match
on across a process boundary, where `instanceof` no longer applies.

---

# 3. Code Organization (MEDIUM)

## One Concept Per File

A file should be nameable after the thing it defines. When `user.ts` holds the
`User` type, the function that builds one, and the predicates that inspect one,
a reader who knows the concept knows the filename — and a reader who opens the
file gets the whole concept rather than a slice of three.

The unit is the concept, not the export. Splitting `User` and `createUser` into
separate files does not improve anything; it just means two opens instead of
one.

**Incorrect:**

```ts
// helpers.ts
export interface User { id: string; email: string }
export function createUser(email: string): User { /* ... */ }
export function formatCurrency(cents: number): string { /* ... */ }
export function debounce<T>(fn: T, ms: number): T { /* ... */ }
```

`helpers.ts` is a name that describes nothing, so nothing can be found in it
except by grep.

**Correct:**

```ts
// user.ts
export interface User {
  id: string;
  email: string;
  createdAt: Date;
}

export function createUser(email: string): User {
  return { id: crypto.randomUUID(), email, createdAt: new Date() };
}
```

The type and the operations that belong to it travel together, and the filename
is a real answer to "where is `User` defined?".

The signal that a file has outgrown one concept is usually its imports: a
cluster that only one export uses is a file trying to separate.

---

## List Exports Explicitly In Barrel Files

`export *` makes the public API of a package a question you can only answer by
opening every file it re-exports. Anything a module adds becomes public
immediately, without review and without a diff at the boundary — including
things that were meant to be internal.

A named list is the API. It shows up in review when it changes, and it lets a
bundler see exactly what is reachable.

**Incorrect:**

```ts
// index.ts
export * from "./user.ts";
export * from "./validation.ts";
```

Adding an internal helper to `validation.ts` silently publishes it, and a name
collision between the two files is a build error with no obvious cause.

**Correct:**

```ts
// index.ts
export { createUser } from "./user.ts";
export type { User } from "./user.ts";
export { validateEmail } from "./validation.ts";
```

The file now reads as a table of contents, and publishing something new is a
deliberate line.

Note the `.ts` extension: this workspace is ESM throughout, and specifiers are
written exactly as resolved.

---

## Prefer Named Imports To Default Imports

A default export has no name at the definition site, so every importer invents
one. The same function ends up as `parse` here and `parseThing` there, and a
grep for either finds a subset of its uses. Renames stop propagating, too — the
compiler cannot flag an importer whose chosen name no longer matches.

**Incorrect:**

```ts
// parse-config.ts
export default function (input: string): Config { /* ... */ }

// a.ts
import parseConfig from "./parse-config.ts";
// b.ts
import parse from "./parse-config.ts"; // same function, different name
```

**Correct:**

```ts
// parse-config.ts
export function parseConfig(input: string): Config { /* ... */ }

// a.ts
import { parseConfig } from "./parse-config.ts";
```

One name, everywhere, and renaming it is a mechanical refactor the compiler can
verify.

Frameworks that require a default export — a route or page module, for
instance — are the exception, and there the name comes from the file path
anyway.

---

## Mark Type-Only Imports With import type

Under `verbatimModuleSyntax` — which this workspace enables — the compiler does
not guess which imports are erasable. An import written as a value import is
emitted as one, so importing a type through it leaves a runtime `import` of a
module that may have side effects, or may not exist at runtime at all.

`import type` states the intent, and is erased completely.

**Incorrect:**

```ts
import { Content, emptyContent } from "./entries.ts";
```

`Content` is a type, but this line emits a value import for it.

**Correct:**

```ts
import { emptyContent } from "./entries.ts";
import type { Content } from "./entries.ts";
```

Two lines, and the type one disappears from the output entirely.

The same applies on the way out: `export type { User }` for a type re-export.
Inline `import { type Content, emptyContent }` is also valid and erases
correctly; pick one form and keep it consistent within a file.

---

## Order A Module Types, Constants, Implementation

A module read top to bottom should introduce its vocabulary before the code
that speaks it: the shapes first, then the fixed values, then the functions.
Anyone opening the file to learn what it does can stop after the first two
sections.

This is a default, not a rule to enforce against sense. A small module with one
type and one function needs no sections at all.

**Correct:**

```ts
/**
 * Parses and normalizes module configuration.
 * @module config
 */

// === Types ===
export interface ModuleOptions {
  setting: string;
}

export interface ModuleResult {
  data: unknown;
}

// === Constants ===
const DEFAULT_OPTIONS: ModuleOptions = {
  setting: "default",
};

// === Implementation ===
export function processData(
  input: unknown,
  options: Partial<ModuleOptions> = {},
): ModuleResult {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  return { data: transform(input, opts) };
}
```

Note the options shape: a `Partial<ModuleOptions>` defaulting to `{}` and
merged over a `DEFAULT_OPTIONS` constant lets a caller override one setting
without restating the rest, and keeps the defaults in one readable place rather
than spread across a parameter list.

---

# 4. Language Idioms (LOW-MEDIUM)

## Reach Through Optional Values With ?. And ??

Manual guards get the edge cases wrong in a way that is hard to see. `a && a.b`
returns `""` or `0` rather than `undefined` when `a` is falsy-but-present, and
`x || fallback` replaces every falsy value, so a legitimate `0` or `""` becomes
the default.

`?.` and `??` test for `null` and `undefined` only, which is almost always the
question actually being asked.

**Incorrect:**

```ts
const name = user && user.profile && user.profile.name;
const pageSize = options.pageSize || 20; // 0 becomes 20
```

**Correct:**

```ts
const name = user?.profile?.name;
const pageSize = options.pageSize ?? 20; // 0 stays 0
```

The intent is one token instead of a repeated subexpression, and zero survives.

`?.` also works for calls and indexes — `fn?.(arg)`, `items?.[0]` — which is
the clean way to invoke an optional callback.

---

## Iterate Arrays With for...of Or Array Methods

`for...in` enumerates *keys*, as strings, including inherited enumerable ones,
in an order the spec does not fully pin down. On an array that means `"0"`
rather than `0`, plus anything a library has attached to `Array.prototype`.

`for...of` yields the elements. `.map` / `.filter` / `.flatMap` say what the
loop is for in its first word.

**Incorrect:**

```ts
for (const i in items) {
  console.log(items[i].name); // i is "0", "1", ...
}
```

**Correct:**

```ts
for (const item of items) {
  console.log(item.name);
}

const names = items.map((item) => item.name);
```

Use `.entries()` when the index is genuinely needed:
`for (const [index, item] of items.entries())`.

`for...in` is not banned outright — it is the right tool for enumerating an
object's own keys, though `Object.keys` / `Object.entries` are usually clearer
and skip the prototype chain.

---
