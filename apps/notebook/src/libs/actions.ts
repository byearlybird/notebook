/**
 * A feature's mutators as the page calls them: without the transaction, and returning a promise.
 * Matches what StarlingDB's client gives each mutator, so a feature names its actions without
 * reaching for the notebook's database.
 */
export type Actions<Mutators> = {
  readonly [Name in keyof Mutators]: Mutators[Name] extends (
    tx: never,
    ...args: infer Args
  ) => infer Result
    ? (...args: Args) => Promise<Result>
    : never;
};
