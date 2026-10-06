---
title: Prefer unknown Over any
impact: CRITICAL
impactDescription: keeps the compiler checking code that handles untrusted input
tags: typescript, types, safety
---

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
