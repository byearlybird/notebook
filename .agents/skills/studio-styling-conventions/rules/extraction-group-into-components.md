---
title: Styles That Always Travel Together Belong To A Component
impact: MEDIUM
impactDescription: turns repeated markup into a named thing with a testable API
tags: tailwind, classnames, composition
---

## Styles That Always Travel Together Belong To A Component

When the same block of markup and classes appears more than once, and the two
copies must stay in step, the missing abstraction is a component — not a shared
string. A component carries the structure, the classes, the ARIA attributes,
and the event wiring as one unit, so none of them can drift apart.

Reach for `cva` inside that component when it supports several visual states.

**Incorrect:**

```tsx
// Repeated inline in two branches of a parent, with a constant to keep the
// class strings in sync.
const PICKER_BUTTON = "flex size-6 items-center justify-center rounded-content";
```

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

export function TypePicker({ onChange, value }: TypePickerProps) {
  return (
    <span className="flex shrink-0 items-center gap-0.5">
      {TYPES.map((type) => (
        <button
          key={type}
          type="button"
          aria-pressed={type === value}
          className={typeButton({ selected: type === value })}
          onClick={() => onChange(type)}
        >
          {GLYPH[type]}
        </button>
      ))}
    </span>
  );
}
```

Note what came along with the classes: `aria-pressed`, the `type="button"`, the
keying. Those are the parts that actually rot when the abstraction is a string.

Two tests for whether extraction is warranted:

1. **Would the copies have to change together?** If yes, extract. If they merely
   happen to match, leave them alone and repeat the classes — see
   `locality-no-class-constants`.
2. **Can you name it?** `TypePicker` and `EntryGlyph` name things. `Wrapper` and
   `StyledBox` do not, and a component you cannot name is a string constant
   wearing a costume.
