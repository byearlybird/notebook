# Styling Conventions

House rules for Tailwind class names in this workspace. They exist so that an
element's appearance is readable from the element itself, and so that the set of
states a component supports is visible in one place.

## Structure

- `rules/` - Individual rule files (one per rule)
  - `_sections.md` - Section metadata (titles, impacts, descriptions)
  - `_template.md` - Template for creating new rules
  - `area-description.md` - Individual rule files
- `metadata.json` - Document metadata (version, organization, abstract)
- **`AGENTS.md`** - Compiled output (generated)

## Rules

### Class Composition (CRITICAL)

- `composition-no-string-building.md` - Never join class names with template
  literals, `+`, or `join`; use `cx`
- `composition-cva-for-state.md` - Declare state-dependent classes as `cva`
  variants

### Class Locality (HIGH)

- `locality-inline-at-element.md` - Write the class string on the element it
  styles
- `locality-no-class-constants.md` - Never assign a bare class string to a
  constant

### Component Extraction (MEDIUM)

- `extraction-group-into-components.md` - Styles that always travel together
  belong to a component

## Core Principles

1. **The element is the documentation** — appearance and markup are the same
   text, so do not split them
2. **Repetition beats a bad abstraction** — two elements that merely happen to
   match should repeat their classes
3. **Variation is declared, not assembled** — `cva` lists every state; string
   operators hide them
4. **Name it or inline it** — an extraction you cannot name is a string constant
   wearing a costume

## Creating a New Rule

1. Copy `rules/_template.md` to `rules/area-description.md`
2. Choose the appropriate area prefix:
   - `composition-` for Class Composition
   - `locality-` for Class Locality
   - `extraction-` for Component Extraction
3. Fill in the frontmatter and content
4. Ensure you have clear examples with explanations

## Impact Levels

- `CRITICAL` - Prevents unreadable or unsearchable class strings
- `HIGH` - Significant readability improvements
- `MEDIUM` - Good practices for cleaner components

## Related

`packages/ui/README.md` states the same two composition rules for the shared
component package. This skill is the expanded version, and applies to app code
as well.
