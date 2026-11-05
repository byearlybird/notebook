import { isCount, isRecord } from "@studio/utils";
import type { Transaction } from "@byearlybird/sqlite";
import { countRecordsBy, selectRecords } from "./sql";
import type { Order } from "./sql";
import type { JsonObject, JsonValue } from "./storage";
import { getEntity, getLive, validateEntityID } from "./state";

// Filter parsing.
export type QueryScalar = string | number | boolean | null;

/** Whether a value can be compared and sorted: null, a boolean, a finite number or a string. */
const isScalar = (value: unknown): value is QueryScalar =>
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

/** Range conditions on a single-valued field; all of them must hold. */
type Comparisons<V extends QueryScalar> = {
  readonly lt?: Extract<V, string | number>;
  readonly lte?: Extract<V, string | number>;
  readonly gt?: Extract<V, string | number>;
  readonly gte?: Extract<V, string | number>;
};

/** A value the field must equal, or ranges it must fall in. */
type FieldCondition<V> = [V] extends [QueryScalar] ? V | Comparisons<V> : never;

/**
 * Conditions on a record's fields, all of which must hold. A field maps to the
 * value it must equal, or to ranges such as `{ gte: 1, lt: 5 }`.
 */
export type Where<T extends object> = string extends keyof T
  ? Readonly<Record<string, QueryScalar | Comparisons<QueryScalar>>>
  : { readonly [K in keyof T & string]?: FieldCondition<Exclude<T[K], undefined>> };

export type Expression =
  | { readonly kind: "and"; readonly conditions: Expression[] }
  | { readonly kind: "or"; readonly conditions: Expression[] }
  | { readonly kind: "eq"; readonly field: string; readonly value: QueryScalar }
  | {
      readonly kind: "lt" | "lte" | "gt" | "gte";
      readonly field: string;
      readonly value: string | number;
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
    case "lt":
    case "lte":
    case "gt":
    case "gte":
      if (typeof value !== "string" && !(typeof value === "number" && Number.isFinite(value)))
        throw new TypeError(`Query range on "${field}" requires a string or finite number`);
      return { kind: operator, field, value };
    default:
      throw new TypeError(`Unknown query operator "${operator}" on "${field}"`);
  }
}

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
/** The records a count covers; order and limit mean nothing to it. */
export type CountOptions<T extends object> = Pick<QueryOptions<T>, "where">;

function parseOrder(orderBy: unknown): Order | undefined {
  if (orderBy === undefined) return undefined;
  const { field, direction = "asc" } = (orderBy ?? {}) as { field?: unknown; direction?: unknown };
  if (typeof field !== "string" || (direction !== "asc" && direction !== "desc"))
    throw new TypeError("Order must name a field and a direction of asc or desc");
  return { field, direction };
}

/**
 * A stored record as reads return it, with the key field holding the entity ID. Every read parses
 * stored JSON afresh, so callers may keep or change what they get.
 */
export const readRecord = (stored: JsonObject, key: string, entityID: string): JsonObject => ({
  ...stored,
  [key]: entityID,
});

/** Reads the matching records, in order, up to the limit. */
export async function readEntities<T extends object>(
  tx: Transaction,
  collection: string,
  options: QueryOptions<T> = {},
  key: string,
): Promise<T[]> {
  if (!isRecord(options)) throw new TypeError("Query options must be an object");
  const { limit } = options;
  if (limit !== undefined && !isCount(limit, 1))
    throw new RangeError("Result limit must be a positive safe integer");
  const condition = options.where === undefined ? undefined : parseWhere(options.where);
  const order = parseOrder(options.orderBy);
  const { sql, params } = selectRecords({ collection, key, condition, order, limit });
  const rows = await tx.exec(sql, params);
  return rows.map(
    (row) => readRecord(JSON.parse(row.value as string) as JsonObject, key, row.id as string) as T,
  );
}

/**
 * How many matching records hold each value of `field`, under `undefined` for records without a
 * single value in it, as sorting leaves them out; so the counts sum to the number of matches.
 */
export async function readCountBy(
  tx: Transaction,
  collection: string,
  field: string,
  options: CountOptions<JsonObject> | undefined,
  key: string,
): Promise<Map<JsonValue | undefined, number>> {
  if (typeof field !== "string") throw new TypeError("Count field must be a string");
  if (options !== undefined && !isRecord(options))
    throw new TypeError("Count options must be an object");
  const condition = options?.where === undefined ? undefined : parseWhere(options.where);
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
