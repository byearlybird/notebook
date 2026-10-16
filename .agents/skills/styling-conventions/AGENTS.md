# Styling Conventions

Tailwind class-name conventions for this workspace. Class names stay on the element they style; variation is declared with cva rather than assembled with string operators; values come from theme tokens rather than arbitrary one-offs; and styles that always travel together become a component rather than a shared string constant.

Version 1.0.0 — byearlybird, August 2026

---

# 1. Class Composition (CRITICAL)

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

---

# 2. Class Locality (HIGH)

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

---

# 3. Theme Tokens (HIGH)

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

---

# 4. Component Extraction (MEDIUM)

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

---
