---
title: Prefer Named Imports To Default Imports
impact: MEDIUM
impactDescription: keeps one name for one thing across the codebase
tags: typescript, modules, imports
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
