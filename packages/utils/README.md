# @studio/utils

Small, dependency-free TypeScript helpers the early bird apps share: a `Result`
type, parsers for untrusted input, local calendar days and a debounce.

```sh
pnpm --filter <your-package> add @studio/utils --workspace
```

```ts
import { describeParseError, localDayKey, parseCount, plural } from "@studio/utils";

const days = parseCount("7", "days"); // a string, so it fails
console.log(days.ok ? plural(days.value, "day") : describeParseError(days.error));
// Days must be a safe integer of at least 0

const count = parseCount(7, "days");
if (count.ok) console.log(plural(count.value, "day")); // 7 days
console.log(localDayKey(new Date(2026, 11, 17))); // 2026-12-17
```

## What's in it

- **Results:** `Result`, `Ok`, `Err`, and `absurd` to end an exhaustive `switch`.
- **Parsers:** turn `unknown` into checked values, each returning a `Result`
  whose `ParseError` names the value and how it was wrong.
- **Brands:** `Branded`, so a checked ID can't be swapped for a plain string.
- **Dates:** a `DayKey` (`YYYY-MM-DD`) in the reader's time zone, with helpers
  to step and format days, weeks and months.
- **Timing and stores:** `debounce` with `flush` and `cancel`, `listeners`,
  and `plural`.

There are no generated API docs. Every export is listed in
[`src/index.ts`](https://github.com/byearlybird/studio/blob/main/packages/utils/src/index.ts).

## Runtimes

Any JavaScript runtime: browsers, Cloudflare Workers and Node 24. It ships
TypeScript source with no build step, so the importer compiles it.

## When not to use it

- For a helper only one app needs. Keep it in that app until a third use.
- For full schema validation of large documents. These parsers are small on
  purpose; reach for a schema library if that need appears.
- For time zones or durations. `date.ts` covers local calendar days only; use
  `Intl` or `Temporal`.

## Stability

Version 0.x and private to the [early bird studio](https://github.com/byearlybird/studio/blob/main/README.md) workspace: it
is not published to a registry and makes no semver promise. A breaking change
lands in the same commit as the apps it breaks.

The workspace's rules for `Result`, `kind` unions and branded types:
[conventions](https://github.com/byearlybird/studio/blob/main/packages/utils/docs/conventions.md)
([ADR 0009](https://github.com/byearlybird/studio/blob/main/docs/adr/0009-result-kind-unions-and-branded-ids.md)). License:
[MPL 2.0](https://github.com/byearlybird/studio/blob/main/LICENSE).
