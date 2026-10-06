---
title: Annotate Return Types On Exported Functions
impact: HIGH
impactDescription: makes a module's contract deliberate rather than a by-product of its body
tags: typescript, types, api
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
