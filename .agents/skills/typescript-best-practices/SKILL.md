---
name: typescript-best-practices
description:
  TypeScript coding standards for writing and reviewing high-quality TypeScript.
  Use when generating new TypeScript, reviewing a file for type-quality issues,
  creating modules or services, converting JavaScript to TypeScript, or
  designing an API or interface. Triggers on tasks involving type annotations,
  any/unknown, type guards, enums, error handling, or module and export
  structure.
license: MIT
metadata:
  author: studio
  version: '1.0.0'
---

# TypeScript Best Practices

Standards for TypeScript that lean on the compiler rather than on discipline.
Types describe what is actually known — `unknown` where nothing is, a guard
where a claim needs checking — expected failures appear in return types instead
of being thrown past their callers, and module boundaries are written out
explicitly so a package's surface is something you can read.

The aim throughout is that a mistake becomes a build error in the file that
caused it, rather than a runtime surprise in someone else's.

## When to Apply

Reference these guidelines when:

- Writing new TypeScript modules, services, or utilities
- Reviewing TypeScript for type-quality issues
- Converting JavaScript to TypeScript
- Designing a public API, interface, or package export list
- Answering questions about TypeScript patterns or type design

Do **not** reach for this skill when:

- The code is plain JavaScript with no TypeScript involved
- Debugging a runtime error — that is a debugging task, not a typing one
- The question is framework-specific; see `vercel-react-best-practices` and
  `vercel-composition-patterns` for React, and `studio-styling-conventions`
  for class names

## Rule Categories by Priority

| Priority | Category          | Impact     | Prefix          |
| -------- | ----------------- | ---------- | --------------- |
| 1        | Type Safety       | CRITICAL   | `types-`        |
| 2        | Error Handling    | HIGH       | `errors-`       |
| 3        | Code Organization | MEDIUM     | `organization-` |
| 4        | Language Idioms   | LOW-MEDIUM | `idioms-`       |

## Quick Reference

### 1. Type Safety (CRITICAL)

- `types-unknown-over-any` - Use `unknown` for values you do not know; `any`
  switches the checker off
- `types-guards-over-assertions` - Narrow with type guards, not `as`
- `types-explicit-return-types` - Annotate return types on exported functions;
  let inference handle locals and React components
- `types-const-assertions` - `as const` to keep literal values from widening
- `types-string-unions-over-enums` - String literal unions instead of enums,
  especially numeric ones

### 2. Error Handling (HIGH)

- `errors-result-for-expected-failure` - Return a `Result` for recoverable
  failure; reserve `throw` for the exceptional
- `errors-typed-error-classes` - Subclass `Error` with `name`, `code`, and
  context fields; never match on message strings

### 3. Code Organization (MEDIUM)

- `organization-one-concept-per-file` - Name the file after the thing it
  defines
- `organization-explicit-exports` - List barrel exports by name; never
  `export *`
- `organization-named-imports` - Named imports and exports over default ones
- `organization-import-type` - `import type` for type-only imports
- `organization-module-structure` - Types, then constants, then implementation

### 4. Language Idioms (LOW-MEDIUM)

- `idioms-optional-chaining` - `?.` and `??` rather than `&&` chains and `||`
  defaults
- `idioms-iterate-values` - `for...of` and array methods; never `for...in` on
  an array

## Quick Decision Table

| Category            | Prefer                      | Avoid                          |
| ------------------- | --------------------------- | ------------------------------ |
| Unknown types       | `unknown`                   | `any`                          |
| Type narrowing      | Type guards                 | `as` assertions                |
| Return types        | Explicit on exported fns    | Inferred on exported fns       |
| Literal values      | `as const`                  | Widened defaults               |
| Enums               | String literal unions       | Numeric enums                  |
| Errors              | `Result` types              | Throwing for control flow      |
| Error identity      | `instanceof` on a subclass  | Matching `error.message`       |
| Barrel files        | Named re-exports            | `export *`                     |
| Imports             | Named imports               | Default imports                |
| Type imports        | `import type`               | Value import of a type         |
| Null checks         | `?.` and `??`               | `&&` chains, `\|\|` defaults    |
| Loops               | `for...of`, `.map()`        | `for...in` on arrays           |

## How to Use

Read individual rule files for detailed explanations and code examples:

```
rules/types-unknown-over-any.md
rules/errors-result-for-expected-failure.md
```

Each rule file contains:

- Brief explanation of why it matters
- Incorrect code example with explanation
- Correct code example with explanation
- Additional context and references

## Full Compiled Document

For the complete guide with all rules expanded: `AGENTS.md`
