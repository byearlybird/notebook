---
title: Iterate Arrays With for...of Or Array Methods
impact: LOW
impactDescription: avoids string keys, inherited properties, and unspecified order
tags: typescript, idioms, iteration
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
