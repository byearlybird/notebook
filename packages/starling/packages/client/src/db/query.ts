import { isRecord } from "@starling/protocol/is-record";
import { absurd } from "@starling/protocol/result";
import {
  canonicalJSON,
  type JsonObject,
  type JsonValue,
  type Key,
  type Range,
  type StorageReader,
} from "./storage";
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
  type IndexSet,
} from "./indexes";

// Filter construction and matching.
export type QueryScalar = string | number | boolean | null;

const conditionBrand: unique symbol = Symbol("query condition");

/** A condition created by a query builder helper. */
export interface QueryCondition {
  readonly [conditionBrand]: true;
}

export type FieldOfType<T extends object, V> = string extends keyof T
  ? string
  : Extract<
      {
        [K in keyof T]-?: Exclude<T[K], undefined> extends V ? K : never;
      }[keyof T],
      string
    >;

type FieldValue<T extends object, K extends string, V> = string extends keyof T
  ? V
  : K extends keyof T
    ? Extract<Exclude<T[K], undefined>, V>
    : never;

type ElementValue<T extends object, K extends string> = string extends keyof T
  ? QueryScalar
  : K extends keyof T
    ? Exclude<T[K], undefined> extends readonly (infer E)[]
      ? Extract<E, QueryScalar>
      : never
    : never;

export interface QueryBuilder<T extends object> {
  and(...conditions: QueryCondition[]): QueryCondition;
  or(...conditions: QueryCondition[]): QueryCondition;
  eq<K extends FieldOfType<T, QueryScalar>>(
    field: K,
    value: FieldValue<T, K, QueryScalar>,
  ): QueryCondition;
  ne<K extends FieldOfType<T, QueryScalar>>(
    field: K,
    value: FieldValue<T, K, QueryScalar>,
  ): QueryCondition;
  lt<K extends FieldOfType<T, string | number>>(
    field: K,
    value: FieldValue<T, K, string | number>,
  ): QueryCondition;
  lte<K extends FieldOfType<T, string | number>>(
    field: K,
    value: FieldValue<T, K, string | number>,
  ): QueryCondition;
  gt<K extends FieldOfType<T, string | number>>(
    field: K,
    value: FieldValue<T, K, string | number>,
  ): QueryCondition;
  gte<K extends FieldOfType<T, string | number>>(
    field: K,
    value: FieldValue<T, K, string | number>,
  ): QueryCondition;
  /** The field is an array holding this value. */
  has<K extends FieldOfType<T, readonly QueryScalar[]>>(
    field: K,
    value: ElementValue<T, K>,
  ): QueryCondition;
  /** The field is a string containing this text, ignoring case. */
  contains<K extends FieldOfType<T, string>>(field: K, text: string): QueryCondition;
}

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

export function buildQueryCondition<T extends object>(
  build: (builder: QueryBuilder<T>) => QueryCondition,
): Expression {
  // Tokens are valid only for this build, so a callback cannot supply a condition from elsewhere.
  const expressions = new WeakMap<QueryCondition, Expression>();

  const add = (expression: Expression): QueryCondition => {
    const token: QueryCondition = Object.freeze({ [conditionBrand]: true as const });
    expressions.set(token, expression);
    return token;
  };

  const resolve = (condition: QueryCondition): Expression => {
    const expression =
      typeof condition === "object" && condition !== null ? expressions.get(condition) : undefined;
    if (!expression) {
      throw new TypeError("Query callback must return a helper-built condition");
    }
    return expression;
  };

  const group = (kind: "and" | "or", conditions: QueryCondition[]) => {
    if (conditions.length === 0) {
      throw new TypeError(`${kind} requires helper-built conditions`);
    }
    return add({ kind, conditions: conditions.map(resolve) });
  };

  const compare = (kind: ComparisonKind, field: string, value: QueryScalar) => {
    if (typeof field !== "string" || !isScalar(value)) {
      throw new TypeError("Query comparisons require a field and scalar value");
    }
    if (kind !== "eq" && kind !== "ne" && typeof value !== "string" && typeof value !== "number") {
      throw new TypeError("Query range values must be strings or numbers");
    }
    return add({ kind, field, value });
  };

  const has = (field: string, value: QueryScalar) => {
    if (typeof field !== "string" || !isScalar(value)) {
      throw new TypeError("Query comparisons require a field and scalar value");
    }
    return add({ kind: "has", field, value });
  };

  const contains = (field: string, text: string) => {
    if (typeof field !== "string" || typeof text !== "string") {
      throw new TypeError("Text conditions require a field and a string");
    }
    // Stored lowercased, so matching lowercases only the record's value.
    return add({ kind: "contains", field, value: text.toLowerCase() });
  };

  const builder: QueryBuilder<T> = {
    and: (...conditions) => group("and", conditions),
    or: (...conditions) => group("or", conditions),
    eq: (field, value) => compare("eq", field, value),
    ne: (field, value) => compare("ne", field, value),
    lt: (field, value) => compare("lt", field, value),
    lte: (field, value) => compare("lte", field, value),
    gt: (field, value) => compare("gt", field, value),
    gte: (field, value) => compare("gte", field, value),
    has: (field, value) => has(field, value),
    contains: (field, text) => contains(field, text),
  };

  return resolve(build(builder));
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

export type QueryFilter<T extends object> = (builder: QueryBuilder<T>) => QueryCondition;

// A cursor is bound to collection, filter expression and projection, but limits
// can change. It is a continuation of current state, not a snapshot.
export type QueryCursor = { definition: string; after: string };
/** Matching records, and a cursor when more matches follow. */
export type QueryResult<T extends object> = { data: T[]; cursor: QueryCursor | null };
/** Sorts by one field holding a single value, then by entity ID. Records without one are left out. */
export type OrderBy<T extends object> = {
  field: FieldOfType<T, QueryScalar>;
  direction?: "asc" | "desc";
};
export type QueryOptions<T extends object, Field extends keyof T & string = keyof T & string> = {
  filter?: QueryFilter<T>;
  /** Sort order; entity-ID order by default. */
  orderBy?: OrderBy<T>;
  /** Fields to return; whole records by default. */
  fields?: readonly Field[];
  /** At most this many results; all of them by default. */
  limit?: number;
  /** Where an earlier read with the same collection, filter, fields and order stopped. */
  cursor?: QueryCursor | null;
};

function positiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new RangeError(`${label} must be a positive safe integer`);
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
  options: QueryOptions<T> = {},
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
  if (options.filter !== undefined && typeof options.filter !== "function")
    throw new TypeError("Query filter must be a callback");
  const condition = options.filter ? buildQueryCondition(options.filter) : undefined;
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
    throw new TypeError("Continuation must use the same collection, filter, fields and order");
  }
  return { condition, selectedFields, definition, order, limit, after: continuation?.after };
}

function project(document: JsonObject, selectedFields: readonly string[] | undefined): JsonObject {
  if (!selectedFields) return { ...document };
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
  throw new TypeError("Continuation must use the same collection, filter, fields and order");
}

/** The upgraded record, when it exists and matches the query's filter. */
type Matching = (id: string, value: JsonObject | undefined) => JsonObject | undefined;

export async function readEntities<T extends object>(
  store: StorageReader,
  collection: string,
  options: QueryOptions<T> | undefined,
  upgrade: Upgrade,
  indexes: IndexSet,
): Promise<QueryResult<T>> {
  const query = prepareQuery(collection, options);
  const { condition, selectedFields, definition, order, limit } = query;
  const nextBatch = await candidateBatches(store, collection, condition, indexes);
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
    return sortEntities(nextBatch, matching, { ...query, order });
  }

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
): Promise<QueryResult<T>> {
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
): Promise<QueryResult<T>> {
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
  return document ? ({ ...upgrade(document, entityID) } as T) : undefined;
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
  return { kind: "live", record: { ...upgrade(value, entityID) } as T };
}
