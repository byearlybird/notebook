---
title: Never Assign A Bare Class String To A Constant
impact: HIGH
impactDescription: prevents constants that fossilize a coincidence into a contract
tags: tailwind, classnames, duplication
---

## Never Assign A Bare Class String To A Constant

Extracting a repeated class string looks like removing duplication, but two
elements sharing a string today is usually a coincidence, not a contract. The
constant then makes the coincidence load-bearing: the next person who needs one
of them to differ must either edit both or unpick the extraction.

**Repeating a class string across elements is fine.** Prefer it to a constant.

**Incorrect:**

```tsx
const SLOT = "w-4 shrink-0 self-center";

<span className={cx(SLOT, "text-text-muted")}>
  <MinusIcon />
</span>
<button className={cx(SLOT, "rounded-content hover:text-text")}>
  <CircleIcon />
</button>
```

`SLOT` names nothing a reader can picture, and reading either element now takes
two hops.

**Correct:**

```tsx
<span className="w-4 shrink-0 self-center text-text-muted">
  <MinusIcon />
</span>
<button className="w-4 shrink-0 self-center rounded-content hover:text-text">
  <CircleIcon />
</button>
```

Both elements are now readable on their own, and either can drift without
disturbing the other.

If the repetition is genuinely a contract rather than a coincidence — the two
strings must always match, because they are two renderings of one thing — the
answer is a component or a `cva`, not a string constant. See
`extraction-group-into-components`.
