// Each brand is cast only by the function that checks it or makes a new one
// (docs/adr/0009-result-kind-unions-and-branded-ids.md).

declare const brand: unique symbol;
export type Branded<T, N extends string> = T & { readonly [brand]: N };
