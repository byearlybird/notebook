---
title: Declare State-Dependent Classes As cva Variants
impact: CRITICAL
impactDescription: puts every visual state of a component in one readable table
tags: tailwind, classnames, cva, variants
---

## Declare State-Dependent Classes As cva Variants

Once a class string varies by more than a single flag, inline conditionals stop
answering the question a reader actually has: *what are all the states this
thing can be in?* A `cva` call answers it, because every variant is listed in
one place.

Prefer string unions over booleans for variant names. `status: { complete,
incomplete }` extends to a third state without touching call sites; `complete:
{ true, false }` does not, and it forces an empty `false` branch.

**Incorrect:**

```tsx
<button
  className={cx(
    "flex size-6 items-center justify-center rounded-content",
    selected ? "bg-surface text-text" : "text-text-disabled hover:text-text-muted",
  )}
/>
```

Readable at one variant, but the second and third conditions turn this into a
thicket, and nothing names the states.

**Correct:**

```tsx
const typeButton = cva("flex size-6 items-center justify-center rounded-content", {
  variants: {
    selected: {
      true: "bg-surface text-text",
      false: "text-text-disabled hover:text-text-muted",
    },
  },
});

<button className={typeButton({ selected: type === value })} />;
```

A `cva` defined at module scope is **not** a violation of
`locality-no-class-constants`. The rule there bans opaque string aliases; a
`cva` is a named, typed declaration of a component's visual states, and it is
the sanctioned way to share a definition between elements.

`cva`'s `className` argument appends element-specific utilities, so the classes
unique to one element still live at that element:

```tsx
<input className={entryText({ status, className: "bg-transparent outline-none" })} />
<p className={entryText({ status, className: "cursor-text" })} />
```

Reference: [cva docs](https://cva.style/docs)
