---
title: List Exports Explicitly In Barrel Files
impact: MEDIUM
impactDescription: keeps a package's public surface visible and its unused code droppable
tags: typescript, modules, exports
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
