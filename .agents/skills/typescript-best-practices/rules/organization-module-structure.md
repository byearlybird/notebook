---
title: Order A Module Types, Constants, Implementation
impact: LOW
impactDescription: lets a reader learn the vocabulary before the logic that uses it
tags: typescript, modules, organization
---

## Order A Module Types, Constants, Implementation

A module read top to bottom should introduce its vocabulary before the code
that speaks it: the shapes first, then the fixed values, then the functions.
Anyone opening the file to learn what it does can stop after the first two
sections.

This is a default, not a rule to enforce against sense. A small module with one
type and one function needs no sections at all.

**Correct:**

```ts
/**
 * Parses and normalizes module configuration.
 * @module config
 */

// === Types ===
export interface ModuleOptions {
  setting: string;
}

export interface ModuleResult {
  data: unknown;
}

// === Constants ===
const DEFAULT_OPTIONS: ModuleOptions = {
  setting: "default",
};

// === Implementation ===
export function processData(
  input: unknown,
  options: Partial<ModuleOptions> = {},
): ModuleResult {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  return { data: transform(input, opts) };
}
```

Note the options shape: a `Partial<ModuleOptions>` defaulting to `{}` and
merged over a `DEFAULT_OPTIONS` constant lets a caller override one setting
without restating the rest, and keeps the defaults in one readable place rather
than spread across a parameter list.
