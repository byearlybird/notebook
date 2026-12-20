// Each brand is cast only by the function that checks it or makes a new one.

declare const brand: unique symbol;
export type Branded<T, N extends string> = T & { readonly [brand]: N };
