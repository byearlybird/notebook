---
title: Mark Type-Only Imports With import type
impact: MEDIUM
impactDescription: keeps type imports from surviving as runtime imports
tags: typescript, modules, imports
---

## Mark Type-Only Imports With import type

Under `verbatimModuleSyntax` — which this workspace enables — the compiler does
not guess which imports are erasable. An import written as a value import is
emitted as one, so importing a type through it leaves a runtime `import` of a
module that may have side effects, or may not exist at runtime at all.

`import type` states the intent, and is erased completely.

**Incorrect:**

```ts
import { Content, emptyContent } from "./entries.ts";
```

`Content` is a type, but this line emits a value import for it.

**Correct:**

```ts
import { emptyContent } from "./entries.ts";
import type { Content } from "./entries.ts";
```

Two lines, and the type one disappears from the output entirely.

The same applies on the way out: `export type { User }` for a type re-export.
Inline `import { type Content, emptyContent }` is also valid and erases
correctly; pick one form and keep it consistent within a file.
