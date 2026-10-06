---
title: One Concept Per File
impact: MEDIUM
impactDescription: makes a definition findable from its name alone
tags: typescript, modules, organization
---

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
