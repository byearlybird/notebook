---
title: Write Class Names On The Element They Style
impact: HIGH
impactDescription: lets a reader see what an element looks like without chasing an indirection
tags: tailwind, classnames, readability
---

## Write Class Names On The Element They Style

The value of utility classes is that markup and appearance are the same text.
Moving the string anywhere else — a constant above the component, a helper that
returns it, an object keyed by element name — gives up that value and buys
nothing back.

A reader scanning JSX should be able to answer "what does this look like?"
without scrolling or jumping to a definition.

**Incorrect:**

```tsx
const styles = {
  row: "flex items-baseline gap-3 border-b border-border",
  text: "min-w-0 flex-1 py-1.5 text-body",
};

<li className={styles.row}>
  <p className={styles.text}>{text}</p>
</li>;
```

Now every element requires a lookup, and `styles` will accumulate entries that
are used exactly once.

**Correct:**

```tsx
<li className="flex items-baseline gap-3 border-b border-border">
  <p className="min-w-0 flex-1 py-1.5 text-body">{text}</p>
</li>
```

The only sanctioned indirection is `cva`, and only when a definition genuinely
varies by state — see `composition-cva-for-state`.
