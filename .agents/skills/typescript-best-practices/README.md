# TypeScript Best Practices

Coding standards for TypeScript in this workspace. They exist so that a mistake
becomes a build error in the file that caused it, rather than a runtime surprise
in someone else's.

## Structure

- `rules/` - Individual rule files (one per rule)
  - `_sections.md` - Section metadata (titles, impacts, descriptions)
  - `_template.md` - Template for creating new rules
  - `area-description.md` - Individual rule files
- `metadata.json` - Document metadata (version, organization, abstract)
- **`AGENTS.md`** - Compiled output (generated)

## Rules

### Type Safety (CRITICAL)

- `types-unknown-over-any.md` - Use `unknown` for values you do not know
- `types-guards-over-assertions.md` - Narrow with type guards, not `as`
- `types-explicit-return-types.md` - Annotate return types on exported functions
- `types-const-assertions.md` - `as const` to keep literals from widening
- `types-string-unions-over-enums.md` - String literal unions instead of enums

### Error Handling (HIGH)

- `errors-result-for-expected-failure.md` - Return a `Result` for recoverable
  failure
- `errors-typed-error-classes.md` - Subclass `Error` with `name`, `code`, and
  context fields

### Code Organization (MEDIUM)

- `organization-one-concept-per-file.md` - Name the file after what it defines
- `organization-explicit-exports.md` - List barrel exports by name
- `organization-named-imports.md` - Named imports over default imports
- `organization-import-type.md` - `import type` for type-only imports
- `organization-module-structure.md` - Types, constants, implementation

### Language Idioms (LOW-MEDIUM)

- `idioms-optional-chaining.md` - `?.` and `??` over `&&` chains and `||`
- `idioms-iterate-values.md` - `for...of` and array methods, not `for...in`

## Core Principles

1. **Type what is known, not what is convenient** — `unknown` is a real answer;
   `any` is a refusal to answer
2. **A claim should cost a check** — an assertion the compiler cannot verify
   belongs inside a type guard, where it is validated once
3. **Failure belongs in the signature** — if a caller has to handle it, the
   return type should say so
4. **The boundary is written by hand** — a package's exports are its API, and
   an API should be a list you can read

## Creating a New Rule

1. Copy `rules/_template.md` to `rules/area-description.md`
2. Choose the appropriate area prefix:
   - `types-` for Type Safety
   - `errors-` for Error Handling
   - `organization-` for Code Organization
   - `idioms-` for Language Idioms
3. Fill in the frontmatter and content
4. Ensure you have clear examples with explanations
5. Add the rule to `SKILL.md`, this file, and `AGENTS.md`

## Impact Levels

- `CRITICAL` - Prevents a whole class of runtime error the compiler could have caught
- `HIGH` - Significant correctness or maintainability improvement
- `MEDIUM` - Good practices for clearer modules and boundaries
- `LOW` - Small habits where one form is simply safer than another

## Related

- `studio-styling-conventions` - Tailwind class names in this workspace
- `vercel-react-best-practices` - React and Next.js performance rules
- `vercel-composition-patterns` - React component API design

Workspace settings these rules assume: ESM throughout with explicit `.ts`
specifiers, and `verbatimModuleSyntax` enabled. Note that
`noUncheckedIndexedAccess` is **not** set, so an index access is typed as
present whether or not it is.
