// Values that have passed a check, and that share a primitive type with values
// they must never be swapped for, carry a type-only brand (docs/decisions/code-conventions.md).
// Each brand is cast only by the function that checks it or makes a new one.
// Brands cost nothing at runtime: values stay plain strings and numbers.

declare const brand: unique symbol;
export type Branded<T, N extends string> = T & { readonly [brand]: N };
