# Theme

The tokens: colors, type, radii, layers and each app's hue. Part of [`@studio/ui`](../README.md).

## The palette is closed

`--color-*: initial` drops Tailwind's stock colors, so `bg-white` and
`text-red-500` do not compile. Only the semantic tokens below exist. Add a token
here rather than reaching for a raw value at a usage site.

| Group  | Tokens                                                                   |
| ------ | ------------------------------------------------------------------------ |
| Ground | `bg`, `surface`, `surface-hover`, `border`, `border-strong`, `scrim`     |
| Text   | `text`, `text-muted`, `text-disabled`, `on-fill`                         |
| Action | `action`, `action-hover`, `fill-disabled`, `focus-ring`                  |
| Status | `accent`, `info`, `danger`, `success` — each with `-hover` and `-border` |
| Fill   | `accent-fill`                                                            |
| Layer  | `vellum`, `vellum-flush`, `vellum-opaque`, `vellum-edge`                 |

Every token also has a light value. No light accent reads both as text on the
page and as a fill under `on-fill`, so fill with `accent-fill`, never `accent`.
In light mode that fill reaches only 3:1 under `on-fill`, enough for icons and
large text but not small text.

The type scale (`text-display`, `text-title`, `text-heading`, `text-subhead`,
`text-body`, `text-label`, `text-control`, `text-caption`, `text-micro`) carries
its own line-height, letter-spacing, and weight, so it needs no companion
utilities.
Karla, set on the root as `font-sans`, for all text. A screen's large title
(`page-title`, the title scale in `font-title`) and the welcome wordmark use
`--font-title`, Karla unless an app sets its own in its `@theme`, as Plates
does with Fraunces. Three radii:
`rounded-content` for surfaces such as cards, sheets and menus, `rounded-detail`
for small things inside them such as checkboxes and highlighted rows, and
`rounded-control` for buttons and fields.

The layers follow stationery, and `theme.css` says why by the tokens. Use the
`vellum` and `vellum-flush` utilities for the material (tint and blur
together), and `shadow-float` or `shadow-lifted` for the two heights above
the page.

The theme follows the system: dark by default, and a light palette when the
system prefers light. There is no in-app switch.

Each app has its own hue, set by `data-app` on `<html>`: Notebook keeps the
default yellow (tangerine in light mode, where a yellow can't be read) and
`plates` is a soft green. The
hue replaces only the accent tokens; the neutrals are plain greys in every app.
A component never needs to know which app it is in.
