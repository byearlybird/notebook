# @studio/ui

The early bird design system: a Tailwind v4 token layer and React components
built on it, so every app shares one look.

```sh
pnpm --filter <your-app> add @studio/ui --workspace
```

```css
/* src/index.css */
@import "@studio/ui/theme.css";
@source "../../../packages/ui/src";
```

```tsx
import { Button } from "@studio/ui";

<Button intent="secondary" size="sm" onClick={save}>
  Save
</Button>;
// renders a small secondary button in the app's palette
```

Without the `@source` line, classes these components use are dropped from the
app's build with no error.

## What's in it

- **A closed palette.** Tailwind's stock colors are removed, so `bg-white`
  doesn't compile; only the semantic tokens exist.
- **About thirty component families,** wrapping [Base UI](https://base-ui.com).
- **Dark and light,** following the system, with no in-app switch.
- **A hue per app,** set by `data-app` on `<html>`.

There are no generated API docs. See every component in the gallery at
[ui.byearlybird.com](https://ui.byearlybird.com), and the reference in
[theme](https://github.com/byearlybird/studio/blob/main/packages/ui/docs/theme.md) and
[primitives](https://github.com/byearlybird/studio/blob/main/packages/ui/docs/primitives.md).

## Runtimes

Browsers, with React 19 as a peer dependency and Tailwind CSS v4 in the app's
build. It ships TypeScript source with no build step.

## When not to use it

- For a raw color or one-off value at a call site. Add a token here instead.
- For a component that knows about accounts or data. That belongs in
  [`@studio/app`](https://github.com/byearlybird/studio/blob/main/packages/app/README.md).
- Outside Tailwind v4. The components carry only token classes and have no
  stylesheet of their own.

## Contributing a component

Compose class names with `cx` from `class-variance-authority`, never with
template literals. Add a preview beside it:
[the gallery's README](https://github.com/byearlybird/studio/blob/main/apps/ui/README.md) says how.

## Stability

Version 0.x and private to the [early bird studio](https://github.com/byearlybird/studio/blob/main/README.md) workspace: it
is not published to a registry and makes no semver promise. A breaking change
lands in the same commit as the apps it breaks.

License: [MPL 2.0](https://github.com/byearlybird/studio/blob/main/LICENSE).
