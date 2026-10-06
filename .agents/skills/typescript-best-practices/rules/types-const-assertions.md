---
title: Use const Assertions For Literal Values
impact: MEDIUM
impactDescription: preserves the exact values a config object was written with
tags: typescript, types, literals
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
