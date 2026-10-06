---
title: Reach Through Optional Values With ?. And ??
impact: LOW
impactDescription: replaces hand-written null checks that quietly disagree about zero and empty string
tags: typescript, idioms, nullish
---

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
