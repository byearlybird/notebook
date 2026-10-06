---
title: Narrow With Type Guards, Not Assertions
impact: CRITICAL
impactDescription: replaces an unchecked claim with a check the compiler trusts for a reason
tags: typescript, types, narrowing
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
