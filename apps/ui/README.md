# UI gallery

A gallery of the early bird design system: every `@studio/ui` component and
its variants on one site, for seeing them while building them.

**Status:** beta. Live at [ui.byearlybird.com](https://ui.byearlybird.com).

![The gallery showing Button: its intents, sizes and icon variants](docs/screenshot.png)

## Try it

Open [ui.byearlybird.com](https://ui.byearlybird.com), or from the repo root:

```sh
pnpm install
pnpm dev:ui   # prints Local: http://localhost:1421/
```

The sidebar lists every component; the first, Badge, is open.

## Features

- **One page per component,** with each state side by side rather than behind
  controls.
- **No registration.** A new preview file shows up in the sidebar by its name.
- **Hot reload** as components or their previews change.
- **A Preview per pull request,** to try a component on a phone before merging.

## Writing a preview

Each component has one file in `packages/ui/previews`, named after its source
file: `segmented-control.tsx` is previewed by `segmented-control.preview.tsx`.
Every exported function is one story, rendered in the order written:

```tsx
import { Button } from "@studio/ui";

export function Intents() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button>Primary</Button>
      <Button intent="secondary">Secondary</Button>
    </div>
  );
}
```

- Name stories in PascalCase; `WithIcons` is titled "With icons".
- Import from `@studio/ui`, as an app would, not from the package's `src`.
- Put the disabled and invalid cases on the page: a story is a fixed
  arrangement.

## Develop locally

Needs Node 24 and pnpm. Run everything from the repo root:

```sh
pnpm dev:ui
pnpm exec vp run --filter ui build   # type-check and build to dist/
```

Merging to `main` deploys it. It has no tests: the gallery is where the
components are checked, by eye.

## How it fits in this repo

- [`@studio/ui`](../../packages/ui/README.md): the components it shows, and
  the previews themselves. Previews sit outside the package's `src`, so apps
  scanning `@studio/ui` don't build the previews' utilities into their CSS.

## Links

- Engineering standards: [CLAUDE.md](../../CLAUDE.md)
- License: [MPL 2.0](../../LICENSE)
