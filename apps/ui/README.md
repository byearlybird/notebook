# ui

A gallery of the `@studio/ui` components, for seeing every variant while
building them.

```bash
pnpm dev:ui
```

It serves on port 1421 and hot-reloads as the components or their previews
change.

## Deploying

`pnpm exec vp run --filter ui build` outputs a static `dist/`. It deploys as a
Cloudflare Workers static-assets site (`wrangler.jsonc`), served from
`ui.byearlybird.com`:

```sh
pnpm exec vp run --filter ui release # build, then wrangler deploy
```

A pull request that changes this app or `packages/ui` gets a Preview of its
own, to try a component on a phone before merging
(`.github/workflows/preview.yml`). The workflow posts its URL on the pull
request and deletes the Preview when the pull request closes.

## Writing a preview

Each component has one file in `packages/ui/previews`, named after the
component's source file: `segmented-control.tsx` is previewed by
`segmented-control.preview.tsx`. The app finds them by that suffix, so a new
file shows up in the sidebar with no registration.

Every exported function is one story, rendered in the order it is written:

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
- Show states side by side rather than behind controls -- a story is a
  fixed arrangement, so put the disabled and invalid cases on the page.
- Previews sit outside the package's `src`, so apps scanning `@studio/ui` with
  `@source` don't build their utilities into their own CSS.
