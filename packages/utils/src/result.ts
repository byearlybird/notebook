// Failures on bad input, and exhaustive handling of unions (docs/decisions/code-conventions.md).

/** The value of an operation that can fail on bad input, or why it failed. */
export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export const Ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const Err = <E>(error: E): Result<never, E> => ({ ok: false, error });

/** Ends an exhaustive `switch` over a union: adding a case then fails the build until every `switch` handles it. */
export function absurd(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}
