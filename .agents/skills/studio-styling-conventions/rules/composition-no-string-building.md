---
title: Never Build Class Names With String Operators
impact: CRITICAL
impactDescription: keeps class strings greppable and free of silent duplicates
tags: tailwind, classnames, cx
---

## Never Build Class Names With String Operators

Template literals, `+`, and `join` all produce class strings that cannot be
searched for. Grepping `flex-1` finds nothing when the source reads
`` `${base} flex-1` ``, so a reader auditing where a utility is used gets a
false negative. They also silently emit empty strings and doubled spaces, and
they make a conditional class impossible to see at a glance.

Use `cx` from `class-variance-authority`. It takes any number of arguments,
drops falsy ones, and joins the rest.

**Incorrect:**

```tsx
<p className={`min-w-0 flex-1 py-1.5 ${complete ? "line-through" : ""}`}>{text}</p>
```

The interpolation hides `line-through` from search, and the `: ""` branch is
noise that exists only to satisfy the ternary.

**Correct:**

```tsx
import { cx } from "class-variance-authority";

<p className={cx("min-w-0 flex-1 py-1.5", complete && "line-through")}>{text}</p>;
```

Every utility is now a literal in the source, and the condition reads as a
condition.

When the same element has more than one or two conditional groups, that is the
signal to reach for `cva` instead — see `composition-cva-for-state`.

Reference: [cva docs](https://cva.style/docs)
