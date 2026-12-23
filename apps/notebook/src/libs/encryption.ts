// The package exports its modules only by these names.
/* oxlint-disable import/extensions */
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { managedNonce } from "@noble/ciphers/utils.js";
/* oxlint-enable import/extensions */
import { fromBase64url, toBase64url } from "@studio/contract/ids";
import type { Collections, Json, Tx, Untyped } from "@starlingdb/core";
import type { DatabaseDefinition } from "@starlingdb/worker";

// End-to-end encryption, field by field: StarlingDB stores and syncs a private field's value as
// ciphertext, and merges it as it would any other. Runs in the database's worker, where a
// transaction is synchronous, so the cipher has to be: Web Crypto is not.

/** What each collection encrypts. The server can read every field not listed. */
export type PrivateFields<S extends Collections<S>> = {
  readonly [C in keyof S]?: readonly (keyof S[C])[];
};
type FieldNames = Readonly<Record<string, readonly string[] | undefined>>;
type Values = Record<string, Json>;

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder();
const encrypt = managedNonce(xchacha20poly1305);

let fieldKey: Uint8Array | undefined;

/** The account's key, which has to arrive before a call to any of its databases. */
export function setFieldKey(key: Uint8Array): void {
  fieldKey = key;
}

/** Binds a value to its place, so the server can't pass it off as another record's or field's. */
function cipherFor(collection: string, id: string, field: string) {
  if (!fieldKey) throw new Error("An account's database was used before its key arrived");
  return encrypt(fieldKey, utf8.encode(JSON.stringify([collection, id, field])));
}

/** The same queries and mutators, over a transaction that encrypts and decrypts private fields. */
export function encryptedDatabase<D extends DatabaseDefinition>(
  definition: D,
  privateFields: FieldNames,
): D {
  const wrapAll = (functions: DatabaseDefinition["queries"]) =>
    Object.fromEntries(
      Object.entries(functions).map(([name, run]) => [
        name,
        (tx: Tx, ...args: unknown[]) => run(encryptedTx(tx, privateFields), ...args),
      ]),
    );
  return {
    queries: wrapAll(definition.queries),
    mutators: wrapAll(definition.mutators),
  } as D;
}

function encryptedTx(tx: Tx, privateFields: FieldNames): Tx {
  function mapPrivate<V extends Partial<Values>>(
    collection: string,
    values: V,
    change: (value: Json, field: string) => Json,
  ): V {
    const changed: Partial<Values> = { ...values };
    for (const field of privateFields[collection] ?? []) {
      const value = changed[field];
      // An update leaves out the fields it doesn't set.
      if (value !== undefined) changed[field] = change(value, field);
    }
    return changed as V;
  }

  const encrypted = <V extends Partial<Values>>(collection: string, id: string, values: V): V =>
    mapPrivate(collection, values, (value, field) =>
      toBase64url(cipherFor(collection, id, field).encrypt(utf8.encode(JSON.stringify(value)))),
    );

  const decrypted = <V extends Values>(collection: string, id: string, values: V): V =>
    mapPrivate(collection, values, (value, field) => {
      if (typeof value !== "string") throw new Error(`${collection}.${field} is not encrypted`);
      const bytes = cipherFor(collection, id, field).decrypt(fromBase64url(value));
      return JSON.parse(fromUtf8.decode(bytes)) as Json;
    });

  return {
    insert: (collection, id, values) =>
      tx.insert(collection, id, encrypted(collection, id, values)),
    update: (collection, id, values) =>
      tx.update(collection, id, encrypted(collection, id, values)),
    delete: (collection, id) => tx.delete(collection, id),
    get(collection, id) {
      const values = tx.get(collection, id);
      return values && decrypted(collection, id, values);
    },
    state(collection, id) {
      const state = tx.state(collection, id);
      if (state.kind !== "live") return state;
      return { kind: "live", values: decrypted(collection, id, state.values) };
    },
    query: (collection, options) =>
      tx
        .query(collection, options)
        .map(({ id, values }) => ({ id, values: decrypted(collection, id, values) })),
    count: (collection, options) => tx.count(collection, options),
    countBy: (collection, field, options) => tx.countBy(collection, field, options),
    collections: () => tx.collections(),
    stamps: (collection, id) => tx.stamps(collection, id),
    deletedIds: (collection, limit) => tx.deletedIds(collection, limit),
    deletedCount: (collection) => tx.deletedCount(collection),
  } satisfies Tx<Untyped>;
}
