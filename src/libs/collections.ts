import type { Collections, Query, Tx } from "@byearlybird/starling-db";
import type { ReadTx } from "@byearlybird/starling-client/worker";

// Each feature names its own collections, and its queries and mutators take a transaction over
// those alone, so a feature can't read or write another's records. The notebook's database holds
// them all, and its transactions pass for any feature's.

// `Omit` alone would fold an entry's two kinds into one shape.
type WithoutID<R> = R extends unknown ? Omit<R, "id"> : never;

/** Collections as StarlingDB stores them: each record's ID beside its values, not in them. */
export type Stored<Records> = { [C in keyof Records]: WithoutID<Records[C]> };

/** A stored record with its ID back in it. */
export type RecordOf<V> = V extends unknown ? V & { id: string } : never;

export type RecordsIn<S extends Collections<S>> = {
  /** In ID order unless the query orders them. */
  rows: <C extends keyof S & string>(
    tx: ReadTx<S>,
    collection: C,
    query?: Query<S[C]>,
  ) => RecordOf<S[C]>[];
  row: <C extends keyof S & string>(
    tx: ReadTx<S>,
    collection: C,
    id: string,
  ) => RecordOf<S[C]> | undefined;
  insert: <C extends keyof S & string>(tx: Tx<S>, collection: C, record: RecordOf<S[C]>) => void;
};

/**
 * Names the collections once, as TypeScript can't infer them from a transaction over many.
 */
export function recordsIn<S extends Collections<S>>(): RecordsIn<S> {
  // StarlingDB checks no record against a type, and an ID is whatever a mutator here stored it
  // under: a record is trusted to be what its collection's mutators write.
  return {
    rows: (tx, collection, query) =>
      tx.query(collection, query).map(({ id, values }) => withID(values, id)),
    row: (tx, collection, id) => {
      const values = tx.get(collection, id);
      return values && withID(values, id);
    },
    insert: (tx, collection, record) => {
      const { id, ...values } = record;
      tx.insert(collection, id, values as S[typeof collection]);
    },
  };
}

function withID<V>(values: V, id: string): RecordOf<V> {
  return { ...values, id } as RecordOf<V>;
}
