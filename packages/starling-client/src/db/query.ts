import { absurd, isCount, isRecord } from "@studio/utils";
import { canonicalJSON } from "./storage";
import type { JsonObject, JsonValue, Key, Range, StorageReader } from "./storage";
import {
  entityIDOfLiveKey,
  getEntity,
  getLive,
  liveDocument,
  liveKey,
  READ_BATCH_SIZE,
  validateEntityID,
} from "./state";
import {
  encodeIndexValue,
  entityIDOfIndexKey,
  indexKeyTail,
  indexesCurrent,
  isScalar,
  planIndexScan,
  planOrderedScan,
} from "./indexes";
import type { IndexSet } from "./indexes";

// Filter parsing and matching.
export type QueryScalar = string | number | boolean | null;

export type FieldOfType<T extends object, V> = string extends keyof T
  ? string
  : Extract<
      {
        [K in keyof T]-?: Exclude<T[K], undefined> extends V ? K : never;
      }[keyof T],
      string
    >;

/** Conditions on a single-valued field besides equality; all of them must hold. */
type Comparisons<V extends QueryScalar> = {
  readonly ne?: V;
  readonly lt?: Extract<V, string | number>;
  readonly lte?: Extract<V, string | number>;
  readonly gt?: Extract<V, string | number>;
  readonly gte?: Extract<V, string | number>;
  /** The field is a string containing this text, ignoring case. */
  readonly contains?: Extract<V, string> extends never ? never : string;
};

/** The field is an array holding this value. */
type Membership<E extends QueryScalar> = { readonly has: E };

/** A value the field must equal, or operators it must meet. */
type FieldCondition<V> = [V] extends [readonly (infer E)[]]
  ? Membership<Extract<E, QueryScalar>>
  : [V] extends [QueryScalar]
    ? V | Comparisons<V>
    : never;

/**
 * Conditions on a record's fields, all of which must hold. A field maps to the
 * value it must equal, or to operators such as `{ gte: 1, lt: 5 }` or `{ has: "x" }`.
 */
export type Where<T extends object> = string extends keyof T
  ? Readonly<
      Record<string, QueryScalar | (Comparisons<QueryScalar> & Partial<Membership<QueryScalar>>)>
    >
  : { readonly [K in keyof T & string]?: FieldCondition<Exclude<T[K], undefined>> };

type ComparisonKind = "eq" | "ne" | "lt" | "lte" | "gt" | "gte";
type RangeKind = Exclude<ComparisonKind, "eq" | "ne">;
/** Conditions no index serves; they only narrow the records a read examines. */
type MembershipKind = "has" | "contains";
export type Expression =
  | { readonly kind: "and"; readonly conditions: Expression[] }
  | { readonly kind: "or"; readonly conditions: Expression[] }
  | {
      readonly kind: ComparisonKind | MembershipKind;
      readonly field: string;
      readonly value: QueryScalar;
    };

function compareRange<T extends string | number>(actual: T, expected: T, kind: RangeKind): boolean {
  switch (kind) {
    case "lt":
      return actual < expected;
    case "lte":
      return actual <= expected;
    case "gt":
      return actual > expected;
    case "gte":
      return actual >= expected;
    default:
      return absurd(kind);
  }
}

/** A `where`: one object whose conditions all hold, or an array of them of which any one does. */
export function parseWhere(where: unknown): Expression {
  if (!Array.isArray(where)) return parseConditions(where);
  if (where.length === 0) throw new TypeError("Query where must not be an empty array");
  if (where.length === 1) return parseConditions(where[0]);
  return { kind: "or", conditions: where.map(parseConditions) };
}

function parseConditions(where: unknown): Expression {
  if (!isRecord(where)) throw new TypeError("Query where must be an object or an array of objects");
  const conditions: Expression[] = [];
  for (const [field, condition] of Object.entries(where)) {
    if (isScalar(condition)) {
      conditions.push({ kind: "eq", field, value: condition });
      continue;
    }
    if (!isRecord(condition))
      throw new TypeError(
        `Query condition on "${field}" must be a scalar or an object of operators`,
      );
    const operators = Object.entries(condition);
    if (operators.length === 0)
      throw new TypeError(`Query condition on "${field}" must name an operator`);
    for (const [operator, value] of operators)
      conditions.push(parseOperator(field, operator, value));
  }
  if (conditions.length === 0) throw new TypeError("Query where must hold a condition");
  return conditions.length === 1 ? conditions[0]! : { kind: "and", conditions };
}

function parseOperator(field: string, operator: string, value: unknown): Expression {
  switch (operator) {
    case "ne":
    case "has":
      if (!isScalar(value))
        throw new TypeError(`Query ${operator} on "${field}" requires a scalar value`);
      return { kind: operator, field, value };
    case "lt":
    case "lte":
    case "gt":
    case "gte":
      if (typeof value !== "string" && !(typeof value === "number" && Number.isFinite(value)))
        throw new TypeError(`Query range on "${field}" requires a string or finite number`);
      return { kind: operator, field, value };
    case "contains":
      if (typeof value !== "string")
        throw new TypeError(`Query contains on "${field}" requires a string`);
      // Stored lowercased, so matching lowercases only the record's value.
      return { kind: "contains", field, value: value.toLowerCase() };
    default:
      throw new TypeError(`Unknown query operator "${operator}" on "${field}"`);
  }
}

function matchesQuery(condition: Expression, fields: Readonly<Record<string, JsonValue>>): boolean {
  if (condition.kind === "and")
    return condition.conditions.every((child) => matchesQuery(child, fields));
  if (condition.kind === "or")
    return condition.conditions.some((child) => matchesQuery(child, fields));
  return matchesComparison(condition, fields);
}

function matchesComparison(
  condition: Extract<Expression, { field: string }>,
  fields: Readonly<Record<string, JsonValue>>,
): boolean {
  if (!Object.hasOwn(fields, condition.field)) return false;
  const actual = fields[condition.field];
  const { kind, value } = condition;
  switch (kind) {
    case "has":
      return Array.isArray(actual) && actual.includes(value);
    case "contains":
      return typeof actual === "string" && actual.toLowerCase().includes(value as string);
    case "eq":
      return isScalar(actual) && actual === value;
    case "ne":
      return isScalar(actual) && actual !== value;
    case "lt":
    case "lte":
    case "gt":
    case "gte":
      if (typeof actual === "string" && typeof value === "string")
        return compareRange(actual, value, kind);
      if (typeof actual === "number" && typeof value === "number")
        return compareRange(actual, value, kind);
      return false;
    default:
      return absurd(kind);
  }
}

// A cursor is bound to collection, filter expression and projection, but limits
// can change. It is a continuation of current state, not a snapshot.
export type QueryCursor = { definition: string; after: string };
/** A page of matching records, and a cursor when more matches follow. */
export type QueryPage<T extends object> = { data: T[]; cursor: QueryCursor | null };
/** Sorts by one field holding a single value, then by entity ID. Records without one are left out. */
export type OrderBy<T extends object> = {
  field: FieldOfType<T, QueryScalar>;
  direction?: "asc" | "desc";
};
export type QueryOptions<T extends object, Field extends keyof T & string = keyof T & string> = {
  /** Records to read; every record by default. An array matches records meeting any one of its entries. */
  where?: Where<T> | readonly Where<T>[];
  /** Sort order; entity-ID order by default. */
  orderBy?: OrderBy<T>;
  /** Fields to return; whole records by default. */
  fields?: readonly Field[];
  /** At most this many results; all of them by default. */
  limit?: number;
};
export type PageOptions<
  T extends object,
  Field extends keyof T & string = keyof T & string,
> = QueryOptions<T, Field> & {
  /** At most this many results in the page. */
  limit: number;
  /** Where an earlier page with the same collection, where, fields and order stopped. */
  cursor?: QueryCursor | null;
};
type ReadOptions<T extends object> = QueryOptions<T> & { cursor?: QueryCursor | null };

function positiveInteger(value: number, label: string): void {
  if (!isCount(value, 1)) throw new RangeError(`${label} must be a positive safe integer`);
}

type Order = { field: string; direction: "asc" | "desc" };
/** A read's checked options. `definition` is what a cursor must match; `after` is where the cursor stopped. */
type PreparedQuery = {
  condition: Expression | undefined;
  selectedFields: readonly string[] | undefined;
  definition: string;
  order: Order | undefined;
  limit: number;
  after: string | undefined;
};

function prepareQuery<T extends object>(
  collection: string,
  options: ReadOptions<T> = {},
): PreparedQuery {
  if (!isRecord(options)) throw new TypeError("Query options must be an object");
  const { limit = Number.MAX_SAFE_INTEGER } = options;
  positiveInteger(limit, "Result limit");
  let order: Order | undefined;
  if (options.orderBy !== undefined) {
    const { field, direction = "asc" } = (options.orderBy ?? {}) as {
      field?: unknown;
      direction?: unknown;
    };
    if (typeof field !== "string" || (direction !== "asc" && direction !== "desc"))
      throw new TypeError("Order must name a field and a direction of asc or desc");
    order = { field, direction };
  }
  const condition = options.where === undefined ? undefined : parseWhere(options.where);
  if (options.fields !== undefined && !Array.isArray(options.fields))
    throw new TypeError("Fields must be an array");
  // Fields are strings, checked below, in code-unit order.
  const selectedFields =
    // oxlint-disable-next-line typescript/require-array-sort-compare
    options.fields === undefined ? undefined : [...new Set(options.fields)].sort();
  if (selectedFields?.some((field) => typeof field !== "string"))
    throw new TypeError("Invalid field");
  const definition = canonicalJSON([
    collection,
    condition ?? null,
    selectedFields ?? null,
    order ?? null,
  ]);
  const continuation = options.cursor;
  if (
    continuation !== undefined &&
    continuation !== null &&
    (typeof continuation !== "object" ||
      continuation.definition !== definition ||
      typeof continuation.after !== "string")
  ) {
    throw new TypeError("Continuation must use the same collection, where, fields and order");
  }
  return { condition, selectedFields, definition, order, limit, after: continuation?.after };
}

/** The selected fields of a record the collection's reader made, or the whole record. */
function project(document: JsonObject, selectedFields: readonly string[] | undefined): JsonObject {
  if (!selectedFields) return document;
  // A null prototype keeps a field named __proto__ as data; spreading copies it as an own property.
  const data: JsonObject = Object.create(null);
  for (const field of selectedFields)
    if (Object.hasOwn(document, field)) data[field] = document[field]!;
  return { ...data };
}

/**
 * Turns a stored record of any earlier shape into the one reads return, given
 * its entity ID. Reads apply it; storage keeps what was synced.
 */
export type Upgrade = (stored: JsonObject, entityID: string) => JsonObject;

type Candidate = { id: string; value: JsonObject | undefined };
type CandidateBatches = (
  after: string | undefined,
  limit: number,
) => Promise<{ items: Candidate[]; hasMore: boolean }>;

/** Reads possible matches in entity-ID order: from an index prefix when one answers the filter, otherwise every live record. */
async function candidateBatches(
  store: StorageReader,
  collection: string,
  condition: Expression | undefined,
  indexes: IndexSet,
): Promise<CandidateBatches> {
  const prefix = planIndexScan(indexes, collection, condition);
  // An index prefix holds one entry per matching ID, in ID order.
  if (prefix && (await indexesCurrent(store, indexes))) {
    return async (after, limit) => {
      const page = await store.scan(
        { prefix },
        { limit, after: after === undefined ? undefined : [...prefix, after] },
      );
      const ids = page.items.map(({ key }) => entityIDOfIndexKey(key));
      const values = await store.getMany(ids.map((id) => liveKey(collection, id)));
      return {
        items: ids.map((id, i) => ({ id, value: liveDocument(values[i]) })),
        hasMore: page.hasMore,
      };
    };
  }
  return async (after, limit) => {
    const page = await store.scan(
      { prefix: ["live", collection] },
      { limit, after: after === undefined ? undefined : liveKey(collection, after) },
    );
    return {
      items: page.items.map(({ key, value }) => ({
        id: entityIDOfLiveKey(key),
        value: liveDocument(value),
      })),
      hasMore: page.hasMore,
    };
  };
}

/**
 * A record's place in a sort: its encoded sort value, then its entity ID. The
 * encoding orders values by type, then by value, so plain string comparison sorts.
 */
type Position = readonly [value: string, id: string];
function comparePositions(left: Position, right: Position): number {
  if (left[0] !== right[0]) return left[0] < right[0] ? -1 : 1;
  if (left[1] !== right[1]) return left[1] < right[1] ? -1 : 1;
  return 0;
}

function parsePosition(after: string): Position {
  let position: unknown;
  try {
    position = JSON.parse(after);
  } catch {
    /* reported below */
  }
  if (Array.isArray(position) && position.length === 2) {
    const [value, id]: unknown[] = position;
    if (typeof value === "string" && typeof id === "string") return [value, id];
  }
  throw new TypeError("Continuation must use the same collection, where, fields and order");
}

/** The upgraded record, when it exists and matches the query's filter. */
type Matching = (id: string, value: JsonObject | undefined) => JsonObject | undefined;

export async function readEntities<T extends object>(
  store: StorageReader,
  collection: string,
  options: ReadOptions<T> | undefined,
  upgrade: Upgrade,
  indexes: IndexSet,
): Promise<QueryPage<T>> {
  const query = prepareQuery(collection, options);
  const { condition, selectedFields, definition, order, limit } = query;
  // Filters, sorts and projections see the upgraded record, as callers do.
  const matching: Matching = (id, value) => {
    const document = value && upgrade(value, id);
    return document && (!condition || matchesQuery(condition, document)) ? document : undefined;
  };
  if (order) {
    const range = planOrderedScan(indexes, collection, condition, order.field);
    if (range && (await indexesCurrent(store, indexes))) {
      return readIndexOrder(store, collection, range, matching, { ...query, order });
    }
    const batches = await candidateBatches(store, collection, condition, indexes);
    return sortEntities(batches, matching, { ...query, order });
  }
  const nextBatch = await candidateBatches(store, collection, condition, indexes);

  // Reads until one match past the page, so a cursor always means more matches follow.
  const data: T[] = [];
  // Set once the page is full: the ID of its last record.
  let pageEnd: string | undefined;
  let scannedAfter = query.after;
  for (;;) {
    const page = await nextBatch(scannedAfter, READ_BATCH_SIZE);
    for (const { id, value } of page.items) {
      const document = matching(id, value);
      if (!document) continue;
      if (pageEnd !== undefined) return { data, cursor: { definition, after: pageEnd } };
      data.push(project(document, selectedFields) as T);
      if (data.length === limit) pageEnd = id;
    }
    if (!page.hasMore) return { data, cursor: null };
    scannedAfter = page.items.at(-1)!.id;
  }
}

/**
 * Reads matches in sort order straight from an index range, stopping once it has
 * `limit` of them and has seen whether another follows. It returns exactly what
 * `sortEntities` would: index keys end in the encoded sort value and the ID.
 */
async function readIndexOrder<T extends object>(
  store: StorageReader,
  collection: string,
  range: Range,
  matching: Matching,
  { selectedFields, definition, order, limit, after }: PreparedQuery & { order: Order },
): Promise<QueryPage<T>> {
  const data: T[] = [];
  // Set once the page is full: the position of its last record.
  let pageEnd: Position | undefined;
  let scanAfter: Key | undefined =
    after === undefined ? undefined : [...range.prefix, ...parsePosition(after)];
  for (;;) {
    // Read only as far as the page could need: its remaining results and one more.
    const page = await store.scan(range, {
      limit: Math.min(READ_BATCH_SIZE, limit - data.length + 1),
      after: scanAfter,
      reverse: order.direction === "desc",
    });
    const values = await store.getMany(
      page.items.map(({ key }) => liveKey(collection, entityIDOfIndexKey(key))),
    );
    for (const [i, { key }] of page.items.entries()) {
      const document = matching(entityIDOfIndexKey(key), liveDocument(values[i]));
      if (!document) continue;
      if (pageEnd) return { data, cursor: { definition, after: JSON.stringify(pageEnd) } };
      data.push(project(document, selectedFields) as T);
      if (data.length === limit) pageEnd = indexKeyTail(key);
    }
    if (!page.hasMore) return { data, cursor: null };
    scanAfter = page.items.at(-1)!.key;
  }
}

/**
 * Reads every match and keeps the first `limit` after the cursor in sort order,
 * plus one more to tell whether another page follows. Memory stays proportional
 * to the limit, not to the number of matches.
 */
async function sortEntities<T extends object>(
  nextBatch: CandidateBatches,
  matching: Matching,
  { selectedFields, definition, order, limit, after }: PreparedQuery & { order: Order },
): Promise<QueryPage<T>> {
  const sign = order.direction === "asc" ? 1 : -1;
  const compare = (left: { position: Position }, right: { position: Position }) =>
    sign * comparePositions(left.position, right.position);
  const start = after === undefined ? undefined : { position: parsePosition(after) };
  const keep = limit === Number.MAX_SAFE_INTEGER ? limit : limit + 1;
  let best: { position: Position; document: JsonObject }[] = [];
  let scannedAfter: string | undefined;
  for (;;) {
    const page = await nextBatch(scannedAfter, READ_BATCH_SIZE);
    for (const { id, value } of page.items) {
      const document = matching(id, value);
      const sortValue =
        document && Object.hasOwn(document, order.field) ? document[order.field] : undefined;
      if (!document || !isScalar(sortValue)) continue;
      const entry = { position: [encodeIndexValue(sortValue), id] as const, document };
      if (!start || compare(entry, start) > 0) best.push(entry);
    }
    // Trim now and then, so sorting stays cheap and memory stays bounded.
    if (best.length > 2 * keep) best = best.sort(compare).slice(0, keep);
    if (!page.hasMore) break;
    scannedAfter = page.items.at(-1)!.id;
  }
  best.sort(compare);
  const hasMore = best.length > limit;
  const page = best.slice(0, limit);
  return {
    data: page.map(({ document }) => project(document, selectedFields) as T),
    cursor: hasMore ? { definition, after: JSON.stringify(page.at(-1)!.position) } : null,
  };
}

export async function readEntity<T extends object>(
  store: StorageReader,
  collection: string,
  entityID: string,
  upgrade: Upgrade,
): Promise<T | undefined> {
  validateEntityID(entityID);
  const document = await getLive(store, collection, entityID);
  return document ? (upgrade(document, entityID) as T) : undefined;
}

/** What this device knows of an ID: a live record, a deletion, or nothing. */
export type RecordState<T> =
  | { readonly kind: "live"; readonly record: T }
  | { readonly kind: "deleted" }
  | { readonly kind: "absent" };

export async function readEntityState<T extends object>(
  store: StorageReader,
  collection: string,
  entityID: string,
  upgrade: Upgrade,
): Promise<RecordState<T>> {
  validateEntityID(entityID);
  const { value } = await getEntity(store, collection, entityID);
  if (value === null) return { kind: "deleted" };
  if (value === undefined) return { kind: "absent" };
  return { kind: "live", record: upgrade(value, entityID) as T };
}
