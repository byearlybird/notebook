# @studio/utils

Small, dependency-free helpers that most packages and apps in the workspace
share. Each module is plain functions over plain data.

- **`result.ts`**: `Result`, `Ok` and `Err` for code that can fail on bad input,
  and `absurd` to end an exhaustive `switch` over a union
  (`docs/decisions/code-conventions.md`).
- **`brand.ts`**: `Branded`, a type-only brand for values that have passed a
  check, so they can't be swapped for plain strings or numbers.
- **`parse.ts`**: parsers that turn `unknown` input into checked values, each
  returning a `Result` with a `ParseError` that names the value and how it was wrong.
- **`date.ts`**: local calendar days. A `DayKey` (`YYYY-MM-DD`) groups dates by
  the reader's day; the rest steps and formats days, weeks and months.
- **`timing.ts`**: `debounce`, with `flush` and `cancel`.
- **`listeners.ts`**: the subscribe and notify pair behind a store's
  `subscribe` method.
- **`plural.ts`**: `plural(3, "day")` is `3 days`.

```bash
pnpm exec vp run --filter @studio/utils test
```

The tests (`tests/`) cover the date math and the parsers.
