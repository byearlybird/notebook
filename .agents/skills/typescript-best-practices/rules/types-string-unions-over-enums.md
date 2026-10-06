---
title: Prefer String Literal Unions To Enums
impact: MEDIUM
impactDescription: avoids a runtime construct and a numeric type that accepts wrong numbers
tags: typescript, types, enums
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
