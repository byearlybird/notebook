# TypeScript and lint settings

2026-10-24

Every package, Starling's included, extends the root `tsconfig.base.json` and is linted and formatted by the root `vite.config.ts`. A package's own tsconfig only adds what its runtime needs: `lib` (DOM, newer ES APIs), `types` and `jsx`.

When Starling joined the repo, its tsconfig and studio's were merged by keeping the stricter of the two: studio's flags plus Starling's `noUncheckedIndexedAccess` and `noImplicitOverride`.

## Imports

- **No file extensions on local imports.** Vite, Wrangler and Vitest resolve them, so the base uses `moduleResolution: "bundler"` without `allowImportingTsExtensions`, and `import/extensions` rejects them. Stylesheets keep `.css`. Scripts that Node runs directly (`node bench/bench.ts`) can't import local files without an extension, so they import none.
- **Types are imported on their own line,** `import type { … }`, never inline `{ type … }` (`typescript/consistent-type-imports` and `import/consistent-type-specifier-style`). `vp check --fix` splits them.
