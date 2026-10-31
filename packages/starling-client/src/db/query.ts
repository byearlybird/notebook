import { isCount, isRecord } from "@studio/utils";
import type { Transaction } from "@byearlybird/sqlite";
import { countRecords, countRecordsBy, selectRecords } from "./sql";
import type { Order, RecordQuery, SortPosition } from "./sql";
import { canonicalJSON } from "./storage";
import type { JsonObject, JsonValue } from "./storage";
import { getEntity, getLive, validateEntityID } from "./state";

// Filter parsing.
export type QueryScalar = string | number | boolean | null;

/** Whether a value can be compared and sorted: null, a boolean, a finite number or a string. */
export const isScalar = (value: unknown): value is QueryScalar =>
  value === null ||
  typeof value === "string" ||
  typeof value === "boolean" ||
  (typeof value === "number" && Number.isFinite(value));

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
type MembershipKind = "has" | "contains";
export type Expression =
  | { readonly kind: "and"; readonly conditions: Expression[] }
  | { readonly kind: "or"; readonly conditions: Expression[] }
  | {
      readonly kind: ComparisonKind | MembershipKind;
      readonly field: string;
      readonly value: QueryScalar;
    };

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

// A cursor is bound to collection, filter expression and order, but limits
// can change. It is a continuation of current state, not a snapshot.
export type QueryCursor = { definition: string; after: string };
/** A page of matching records, and a cursor when more matches follow. */
export type QueryPage<T extends object> = { data: T[]; cursor: QueryCursor | null };
/** Sorts by one field holding a single value, then by entity ID. Records without one are left out. */
export type OrderBy<T extends object> = {
  field: FieldOfType<T, QueryScalar>;
  direction?: "asc" | "desc";
};
export type QueryOptions<T extends object> = {
  /** Records to read; every record by default. An array matches records meeting any one of its entries. */
  where?: Where<T> | readonly Where<T>[];
  /** Sort order; entity-ID order by default. */
  orderBy?: OrderBy<T>;
  /** At most this many results; all of them by default. */
  limit?: number;
};
export type PageOptions<T extends object> = QueryOptions<T> & {
  /** At most this many results in the page. */
  limit: number;
  /** Where an earlier page with the same collection, where and order stopped. */
  cursor?: QueryCursor | null;
};
type ReadOptions<T extends object> = QueryOptions<T> & { cursor?: QueryCursor | null };
/** The records a count covers; order, limit and cursor mean nothing to it. */
export type CountOptions<T extends object> = Pick<QueryOptions<T>, "where">;

function positiveInteger(value: number, label: string): void {
  if (!isCount(value, 1)) throw new RangeError(`${label} must be a positive safe integer`);
}

/** A read's checked options. `definition` is what a cursor must match; `after` is where the cursor stopped. */
type PreparedQuery = {
  condition: Expression | undefined;
  definition: string;
  order: Order | undefined;
  limit: number | undefined;
  after: string | undefined;
};

function prepareQuery<T extends object>(
  collection: string,
  options: ReadOptions<T> = {},
): PreparedQuery {
  if (!isRecord(options)) throw new TypeError("Query options must be an object");
  const { limit } = options;
  if (limit !== undefined) positiveInteger(limit, "Result limit");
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
  const definition = canonicalJSON([collection, condition ?? null, order ?? null]);
  const continuation = options.cursor;
  if (
    continuation !== undefined &&
    continuation !== null &&
    (typeof continuation !== "object" ||
      continuation.definition !== definition ||
      typeof continuation.after !== "string")
  ) {
    throw new TypeError("Continuation must use the same collection, where and order");
  }
  return { condition, definition, order, limit, after: continuation?.after };
}

/**
 * A stored record as reads return it, with the key field holding the entity ID. Every read parses
 * stored JSON afresh, so callers may keep or change what they get.
 */
export const readRecord = (stored: JsonObject, key: string, entityID: string): JsonObject => ({
  ...stored,
  [key]: entityID,
});

function parseSortPosition(after: string): SortPosition {
  let position: unknown;
  try {
    position = JSON.parse(after);
  } catch {
    /* reported below */
  }
  if (Array.isArray(position) && position.length === 2) {
    const [value, id]: unknown[] = position;
    if (isScalar(value) && typeof id === "string") return [value, id];
  }
  throw new TypeError("Continuation must use the same collection, where and order");
}

/** Reads one page of matches, and one more to tell whether a cursor follows. */
export async function readEntities<T extends object>(
  tx: Transaction,
  collection: string,
  options: ReadOptions<T> | undefined,
  key: string,
): Promise<QueryPage<T>> {
  const { condition, definition, order, limit, after } = prepareQuery(collection, options);
  const rows = limit === undefined ? undefined : limit + 1;
  const query: RecordQuery = order
    ? {
        collection,
        key,
        condition,
        order,
        after: after === undefined ? undefined : parseSortPosition(after),
        limit: rows,
      }
    : { collection, key, condition, order, after, limit: rows };
  const { sql, params } = selectRecords(query);
  const matches = await tx.exec(sql, params);
  const page = matches.slice(0, limit).map((row) => ({
    id: row.id as string,
    record: readRecord(JSON.parse(row.value as string) as JsonObject, key, row.id as string),
  }));
  const data = page.map(({ record }) => record as T);
  const last = page.at(-1);
  if (!last || matches.length <= page.length) return { data, cursor: null };
  // A sorted page ends at its last record's sort value, as the SQL compared it.
  const end = order ? JSON.stringify([last.record[order.field], last.id]) : last.id;
  return { data, cursor: { definition, after: end } };
}

function countCondition(options: unknown): Expression | undefined {
  if (options === undefined) return undefined;
  if (!isRecord(options)) throw new TypeError("Count options must be an object");
  return options.where === undefined ? undefined : parseWhere(options.where);
}

/** How many records match. */
export async function readCount(
  tx: Transaction,
  collection: string,
  options: CountOptions<JsonObject> | undefined,
  key: string,
): Promise<number> {
  const { sql, params } = countRecords({ collection, key, condition: countCondition(options) });
  const [row] = await tx.exec(sql, params);
  return row!.count as number;
}

/**
 * How many matching records hold each value of `field`, under `undefined` for records without a
 * single value in it, as sorting leaves them out; so the counts sum to `readCount`.
 */
export async function readCountBy(
  tx: Transaction,
  collection: string,
  field: string,
  options: CountOptions<JsonObject> | undefined,
  key: string,
): Promise<Map<JsonValue | undefined, number>> {
  if (typeof field !== "string") throw new TypeError("Count field must be a string");
  const condition = countCondition(options);
  const { sql, params } = countRecordsBy({ collection, key, condition }, field);
  const counts = new Map<JsonValue | undefined, number>();
  for (const row of await tx.exec(sql, params)) {
    const value = row.key === null ? undefined : (JSON.parse(row.key as string) as JsonValue);
    // Distinct JSON texts can read as one number, such as integers beyond 2 ** 53.
    counts.set(value, (counts.get(value) ?? 0) + (row.count as number));
  }
  return counts;
}

export async function readEntity<T extends object>(
  tx: Transaction,
  collection: string,
  entityID: string,
  key: string,
): Promise<T | undefined> {
  validateEntityID(entityID);
  const document = await getLive(tx, collection, entityID);
  return document ? (readRecord(document, key, entityID) as T) : undefined;
}

/** What this device knows of an ID: a live record, a deletion, or nothing. */
export type RecordState<T> =
  | { readonly kind: "live"; readonly record: T }
  | { readonly kind: "deleted" }
  | { readonly kind: "absent" };

export async function readEntityState<T extends object>(
  tx: Transaction,
  collection: string,
  entityID: string,
  key: string,
): Promise<RecordState<T>> {
  validateEntityID(entityID);
  const { value } = await getEntity(tx, collection, entityID);
  if (value === null) return { kind: "deleted" };
  if (value === undefined) return { kind: "absent" };
  return { kind: "live", record: readRecord(value, key, entityID) as T };
}
