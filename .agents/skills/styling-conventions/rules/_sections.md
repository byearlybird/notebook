# Sections

This file defines all sections, their ordering, impact levels, and descriptions.
The section ID (in parentheses) is the filename prefix used to group rules.

---

## 1. Class Composition (composition)

**Impact:** CRITICAL
**Description:** How a class string is assembled when it varies. String
operators produce unreadable diffs and silent duplicate utilities; `cx` and
`cva` are the only sanctioned tools.

## 2. Class Locality (locality)

**Impact:** HIGH
**Description:** Where a class string is written. It belongs on the element it
styles, never behind a named constant.

## 3. Theme Tokens (tokens)

**Impact:** HIGH
**Description:** Which values a class may use. Sizes, colors, and type come from
the theme scale; arbitrary values are reserved for things no token can express.

## 4. Component Extraction (extraction)

**Impact:** MEDIUM
**Description:** When repetition means a component is missing rather than a
shared string.
