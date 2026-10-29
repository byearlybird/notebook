import { isRecord } from "@studio/utils";
import { canonicalJSON } from "./storage";
import type { Bound, Entry, JsonObject, Key, Range, StorageReader, StorageWriter } from "./storage";
import { entityIDOfLiveKey, liveDocument, READ_BATCH_SIZE, scanAll } from "./state";
import type { EntityValue } from "./state";
import type { Expression, QueryScalar, Upgrade } from "./query";

/** Records which index definitions and upgrades the stored index entries were built with. */
const INDEX_META_KEY = ["meta", "indexes"] as const;

type IndexDefinition = { name: string; fields: readonly string[] };

/** Declared indexes, as the engine uses them. Index entries are local: they are never synced. */
export type IndexSet = {
  /** Identifies the definitions and the upgrades they read through; undefined when none are declared. */
  version: string | undefined;
  byCollection: ReadonlyMap<string, readonly IndexDefinition[]>;
  upgradeFor: (collection: string) => Upgrade;
};

/**
 * Validates declarations: a list per collection, each entry a field or a list of
 * fields. `upgradeVersion` identifies how a collection's records are read, so
 * index entries are rebuilt when that changes.
 */
export function defineIndexes(
  declarations: unknown,
  upgradeFor: (collection: string) => Upgrade,
  upgradeVersion: (collection: string) => string | undefined,
): IndexSet {
  const invalid = () => new TypeError("Indexes must be lists of fields keyed by collection");
  if (!isRecord(declarations)) throw invalid();
  const byCollection = new Map<string, IndexDefinition[]>();
  const upgrades: Record<string, string> = {};
  for (const [collection, list] of Object.entries(declarations)) {
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw invalid();
    const definitions = new Map<string, IndexDefinition>();
    for (const entry of list as unknown[]) {
      const fields = typeof entry === "string" ? [entry] : entry;
      if (
        !Array.isArray(fields) ||
        !fields.length ||
        fields.some((field) => typeof field !== "string") ||
        new Set(fields).size !== fields.length
      )
        throw invalid();
      const name = canonicalJSON(fields as string[]);
      definitions.set(name, { name, fields: [...fields] as string[] });
    }
    if (!definitions.size) continue;
    byCollection.set(collection, [...definitions.values()]);
    // Index entries hold upgraded values, so a changed upgrade means rebuilding them.
    const version = upgradeVersion(collection);
    if (version !== undefined) upgrades[collection] = version;
  }
  const version = byCollection.size
    ? canonicalJSON({
        indexes: Object.fromEntries(
          [...byCollection].map(([collection, list]) => [
            collection,
            list.map(({ fields }) => [...fields]),
          ]),
        ),
        upgrades,
      })
    : undefined;
  return { version, byCollection, upgradeFor };
}

/**
 * Encodes a value as a string key component that sorts by type, then by value
 * within a type: null, false, true, numbers, strings. Numbers use their float64
 * bits, made order-preserving as in the FoundationDB tuple layer.
 */
export function encodeIndexValue(value: QueryScalar): string {
  if (value === null) return "1";
  if (value === false) return "2";
  if (value === true) return "3";
  if (typeof value === "number") {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value === 0 ? 0 : value);
    const negative = view.getUint8(0) >= 128;
    let hex = "";
    for (let i = 0; i < 8; i++) {
      const byte = view.getUint8(i);
      hex += (negative ? 255 - byte : i === 0 ? byte ^ 128 : byte).toString(16).padStart(2, "0");
    }
    return `4${hex}`;
  }
  return `5${value}`;
}

/** Whether a value can be compared, sorted and indexed: null, a boolean, a finite number or a string. */
export const isScalar = (value: unknown): value is QueryScalar =>
  value === null ||
  typeof value === "string" ||
  typeof value === "boolean" ||
  (typeof value === "number" && Number.isFinite(value));

const indexPrefix = (
  collection: string,
  index: IndexDefinition,
  values: readonly QueryScalar[],
): Key => ["index", collection, index.name, ...values.map(encodeIndexValue)];
// An index key is its prefix and then the entity ID, whose components are all strings.
/** The entity ID that ends an index key. */
export const entityIDOfIndexKey = (key: Key) => key.at(-1) as string;
/** The encoded value of an index's last field, and the entity ID, that end an index key. */
export const indexKeyTail = (key: Key) => [key.at(-2) as string, key.at(-1) as string] as const;

/**
 * The index keys for one record. A record gets an entry in an index only when
 * every indexed field holds a single value, since only queries with an equality
 * condition on each field use the index. A record whose upgrade fails gets none,
 * so a broken upgrade cannot stop writes or sync.
 */
function indexKeys(
  indexes: IndexSet,
  collection: string,
  entityID: string,
  value: EntityValue,
): Key[] {
  const definitions = indexes.byCollection.get(collection);
  if (!definitions || !value) return [];
  let document: JsonObject;
  try {
    document = indexes.upgradeFor(collection)(value, entityID);
  } catch {
    return [];
  }
  const keys: Key[] = [];
  for (const index of definitions) {
    const values = index.fields.map((field) =>
      Object.hasOwn(document, field) ? document[field] : undefined,
    );
    if (values.every(isScalar)) keys.push([...indexPrefix(collection, index, values), entityID]);
  }
  return keys;
}

/** The index entries to write and remove when a record's visible value changes. */
export function indexChanges(
  indexes: IndexSet,
  collection: string,
  entityID: string,
  current: EntityValue,
  next: EntityValue,
): { puts: Entry[]; removes: Key[] } {
  const before = new Map(
    indexKeys(indexes, collection, entityID, current).map((key) => [JSON.stringify(key), key]),
  );
  const after = new Map(
    indexKeys(indexes, collection, entityID, next).map((key) => [JSON.stringify(key), key]),
  );
  return {
    puts: [...after].filter(([id]) => !before.has(id)).map(([, key]) => ({ key, value: true })),
    removes: [...before].filter(([id]) => !after.has(id)).map(([, key]) => key),
  };
}

/**
 * Rebuilds every index entry when the stored entries were built with other
 * definitions or upgrades, such as by an earlier app version or a tab still
 * running one. Every write transaction calls this before changing records.
 */
export async function ensureIndexes(store: StorageWriter, indexes: IndexSet): Promise<void> {
  if ((await store.get(INDEX_META_KEY)) === indexes.version) return;
  const stale: Key[] = [];
  for await (const { key } of scanAll(store, ["index"])) stale.push(key);
  if (stale.length) await store.removeMany(stale);
  for (const collection of indexes.byCollection.keys()) {
    let batch: Entry[] = [];
    for await (const { key, value } of scanAll(store, ["live", collection])) {
      for (const indexKey of indexKeys(
        indexes,
        collection,
        entityIDOfLiveKey(key),
        liveDocument(value),
      ))
        batch.push({ key: indexKey, value: true });
      if (batch.length >= READ_BATCH_SIZE) {
        await store.putMany(batch);
        batch = [];
      }
    }
    if (batch.length) await store.putMany(batch);
  }
  if (indexes.version === undefined) await store.removeMany([INDEX_META_KEY]);
  else await store.putMany([{ key: INDEX_META_KEY, value: indexes.version }]);
}

/**
 * The index prefix that answers a filter, if any. An index is used when the
 * filter's top-level conditions include an equality condition on every one of
 * its fields; the one with the most fields wins. Within that prefix entries are
 * in ID order, as collection scans are, so results and cursors are unchanged.
 */
export function planIndexScan(
  indexes: IndexSet,
  collection: string,
  condition: Expression | undefined,
): Key | undefined {
  const definitions = indexes.byCollection.get(collection);
  if (!definitions || !condition) return undefined;
  const equal = equalities(condition);
  let best: { index: IndexDefinition; values: QueryScalar[] } | undefined;
  for (const index of definitions) {
    const values = equalValues(index.fields, equal);
    if (values && (!best || index.fields.length > best.index.fields.length))
      best = { index, values };
  }
  return best && indexPrefix(collection, best.index, best.values);
}

type Comparison = Extract<Expression, { field: string }>;
/** The conditions every match must meet: those joined by `and` from the top. */
function required(condition: Expression | undefined): Comparison[] {
  if (!condition) return [];
  if (condition.kind === "and") return condition.conditions.flatMap(required);
  if (condition.kind === "or") return [];
  return [condition];
}
function equalities(condition: Expression | undefined): Map<string, QueryScalar> {
  const equal = new Map<string, QueryScalar>();
  for (const { kind, field, value } of required(condition))
    if (kind === "eq" && !equal.has(field)) equal.set(field, value);
  return equal;
}
/** The value each field must equal, or undefined when one has no equality condition. */
function equalValues(
  fields: readonly string[],
  equal: ReadonlyMap<string, QueryScalar>,
): QueryScalar[] | undefined {
  const values: QueryScalar[] = [];
  for (const field of fields) {
    const value = equal.get(field);
    if (value === undefined) return undefined;
    values.push(value);
  }
  return values;
}

/**
 * The index range that lists a sorted query's matches in sort order, if any. An
 * index serves the sort when its last field is the sort field and each earlier
 * field has an equality condition; the one with the most fields wins. Within
 * that prefix, entries sort by value, then ID, exactly as the sort does.
 * Conditions on the sort field become bounds, kept within the value's type,
 * since a comparison only matches values of its own type.
 *
 * None is used when an equality index matches more of the query's equality
 * conditions than the range does: walking a range that skips a selective
 * condition can look up most of the collection to fill a page, while that
 * index reads only the matches, which are then sorted in memory.
 */
export function planOrderedScan(
  indexes: IndexSet,
  collection: string,
  condition: Expression | undefined,
  sortField: string,
): Range | undefined {
  const definitions = indexes.byCollection.get(collection) ?? [];
  const equal = equalities(condition);
  let best: { index: IndexDefinition; values: QueryScalar[] } | undefined;
  for (const index of definitions) {
    if (index.fields.at(-1) !== sortField) continue;
    const values = equalValues(index.fields.slice(0, -1), equal);
    if (values && (!best || index.fields.length > best.index.fields.length))
      best = { index, values };
  }
  if (!best) return undefined;
  // An equality condition on the sort field becomes a bound, so the range uses it too.
  const rangeEqualities = best.values.length + (equal.has(sortField) ? 1 : 0);
  for (const index of definitions)
    if (index.fields.length > rangeEqualities && equalValues(index.fields, equal)) return undefined;
  const prefix = indexPrefix(collection, best.index, best.values);
  // A bound is the prefix and one encoded component after it.
  type Limit = { encoded: string; inclusive: boolean };
  let start: Limit | undefined;
  let end: Limit | undefined;
  const at = ({ encoded, inclusive }: Limit): Bound => ({ key: [...prefix, encoded], inclusive });
  // Bounds share the prefix, so the tightest is decided by the last component; an exclusive bound is tighter.
  const raise = (encoded: string, inclusive: boolean) => {
    if (!start || encoded > start.encoded || (encoded === start.encoded && !inclusive))
      start = { encoded, inclusive };
  };
  const lower = (encoded: string, inclusive: boolean) => {
    if (!end || encoded < end.encoded || (encoded === end.encoded && !inclusive))
      end = { encoded, inclusive };
  };
  for (const { kind, field, value } of required(condition)) {
    if (field !== sortField || kind === "ne" || kind === "has" || kind === "contains") continue;
    const encoded = encodeIndexValue(value);
    if (kind === "eq") {
      raise(encoded, true);
      lower(encoded, true);
      continue;
    }
    // A type's values all start with its tag, so its region runs up to the next tag.
    const tag = encoded[0]!;
    raise(tag, true);
    lower(String.fromCharCode(tag.charCodeAt(0) + 1), false);
    if (kind === "gt" || kind === "gte") raise(encoded, kind === "gte");
    else lower(encoded, kind === "lte");
  }
  return { prefix, ...(start && { start: at(start) }), ...(end && { end: at(end) }) };
}

/** Whether stored index entries match these definitions. When another version's tab rebuilt them, reads scan instead. */
export async function indexesCurrent(store: StorageReader, indexes: IndexSet): Promise<boolean> {
  return indexes.version !== undefined && (await store.get(INDEX_META_KEY)) === indexes.version;
}
