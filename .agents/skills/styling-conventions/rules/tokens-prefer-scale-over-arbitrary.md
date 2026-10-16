---
title: Prefer Theme Tokens Over Arbitrary Values
impact: HIGH
impactDescription: keeps sizes, colors, and type on the shared scale so the UI stays consistent
tags: tailwind, tokens, arbitrary-values, theme
---

## Prefer Theme Tokens Over Arbitrary Values

An arbitrary value like `w-[10px]` or `text-[#9a948d]` is a one-off. It sits off
the scale that every other element uses, so it drifts from its neighbours, a
theme change can't reach it, and the next reader can't tell whether `10px` was
a deliberate choice or just a guess.

Reach for the closest standard token. A pixel or two of difference is almost
never worth leaving the scale. In Tailwind v4 the spacing scale has a step every
`0.25rem` (`w-2.5` is 10px, `w-13` is 52px), so a token almost always exists.

**Incorrect:**

```tsx
<span className="w-[10px] rounded-[2px] text-[13px] text-[#9a948d]" />
```

Each of these values already has a token. The class just bypasses it, and the
color is a theme token copied as a literal, so it won't follow the token if the
token ever changes.

**Correct:**

```tsx
<span className="w-2.5 rounded-content text-label text-text-muted" />
```

Every value now comes from the scale or the theme.

**When an arbitrary value is fine:**

- The value is computed, so no single token can express it, e.g.
  `w-[min(22.5rem,calc(100vw-2.5rem))]` or `pb-[calc(var(--safe-bottom)+2rem)]`.
- It reads a runtime CSS variable that a library or the platform sets, e.g.
  `translate-x-[var(--drawer-swipe-movement-x,0px)]`.
- It's a list that has no utility, e.g. `transition-[opacity,translate]`.

Arbitrary *variants* such as `data-[slot=input]:` or `aria-[current=page]:` are
selectors, not values, so this rule doesn't apply to them.

If the same off-scale value keeps showing up, it belongs in the theme as a named
token rather than repeated as an arbitrary value.

Reference: [Tailwind theme variables](https://tailwindcss.com/docs/theme)
