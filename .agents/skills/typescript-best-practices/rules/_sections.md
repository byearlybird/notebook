# Sections

This file defines all sections, their ordering, impact levels, and descriptions.
The section ID (in parentheses) is the filename prefix used to group rules.

---

## 1. Type Safety (types)

**Impact:** CRITICAL
**Description:** Whether the compiler can see a mistake before it ships. Every
rule here trades a small amount of typing effort for an error that surfaces at
build time instead of at runtime.

## 2. Error Handling (errors)

**Impact:** HIGH
**Description:** Making failure part of a function's type. Expected failures
belong in the return type, where a caller cannot forget them; genuinely
exceptional ones belong in typed error classes that carry their context.

## 3. Code Organization (organization)

**Impact:** MEDIUM
**Description:** Where things live and how they are named at the module
boundary, so that a reader can find a definition and a bundler can drop what is
unused.

## 4. Language Idioms (idioms)

**Impact:** LOW-MEDIUM
**Description:** Small habits with no design content, where one form is simply
safer or clearer than another.
