import { absurd } from "@studio/utils";
import type { SqlValue } from "@byearlybird/sqlite";
import type { Expression, QueryScalar } from "./query";

// The engine's tables and the SQL its queries compile to. Records are stored as canonical JSON
// text, and every condition and sort reads them with SQLite's JSON functions, following the
// engine's rules: a comparison only holds against a value of its own type, and a sort orders null,
// false, true, numbers, then strings, then entity IDs, leaving out records without a single value.
//
// The collection's key field reads as the entity ID, as records read, whatever the stored JSON holds.
//
// Known differences from comparing in JavaScript: strings, entity IDs included, compare as UTF-8
// bytes rather than UTF-16 code units, which orders characters from U+E000 to U+FFFF after those
// beyond U+FFFF; and field names may not hold a double quote.

/**
 * The engine's tables, one statement each, as `exec` runs one at a time. `confirmed.value` is the
 * server-confirmed value of a record with pending mutations: SQL NULL while unknown, `'null'` once
 * deleted, otherwise its JSON. `meta` holds the sync state in its row `sync`.
 */
export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS records (collection TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (collection, id)) STRICT, WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS deleted (collection TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (collection, id)) STRICT, WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS confirmed (collection TEXT NOT NULL, id TEXT NOT NULL, value TEXT, PRIMARY KEY (collection, id)) STRICT, WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS outbox (mutation_id INTEGER PRIMARY KEY, epoch INTEGER NOT NULL, mutations TEXT NOT NULL) STRICT",
  "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT, WITHOUT ROWID",
] as const;

export type Sql = { sql: string; params: SqlValue[] };

export type Order = { field: string; direction: "asc" | "desc" };
/** Where a sorted page ended: its last record's sort value and entity ID. */
export type SortPosition = readonly [value: QueryScalar, id: string];

/** The records a read or count covers: one collection's, matching a condition. */
export type RecordFilter = {
  collection: string;
  /** The collection's key field, which holds the entity ID. */
  key: string;
  condition: Expression | undefined;
};

/** A read of one collection's records, continuing after the last record of an earlier page. */
export type RecordQuery = RecordFilter & {
  /** At most this many rows; every match when undefined. */
  limit: number | undefined;
} & (
    | { order: undefined; after: string | undefined }
    | { order: Order; after: SortPosition | undefined }
  );

/** The `WHERE` terms that select a filter's records, binding into `params`. */
function filterTerms(filter: RecordFilter, params: SqlValue[]) {
  params.push(filter.collection);
  const where = ["collection = ?"];
  const field = (name: string) => (name === filter.key ? keyField : jsonField(name));
  if (filter.condition) where.push(compile(filter.condition, field, params));
  return { where, field };
}

/** Selects the records a query matches, `id` and `value` columns, in its order. */
export function selectRecords(query: RecordQuery): Sql {
  const params: SqlValue[] = [];
  const { where, field } = filterTerms(query, params);
  let orderBy: string;
  if (query.order === undefined) {
    if (query.after !== undefined) {
      where.push("id > ?");
      params.push(query.after);
    }
    orderBy = "id";
  } else {
    const { direction } = query.order;
    const sorted = field(query.order.field);
    const descending = direction === "desc" ? " DESC" : "";
    where.push(`${sorted.rank} IS NOT NULL`);
    if (query.after) where.push(continuation(sorted, direction, query.after, params));
    orderBy = `${sorted.rank}${descending}, ${sorted.value}${descending}, id${descending}`;
  }
  let limit = "";
  if (query.limit !== undefined) {
    limit = " LIMIT ?";
    params.push(query.limit);
  }
  return {
    sql: `SELECT id, value FROM records WHERE ${where.join(" AND ")} ORDER BY ${orderBy}${limit}`,
    params,
  };
}

/** Counts the records a filter matches, in one `count` column. */
export function countRecords(filter: RecordFilter): Sql {
  const params: SqlValue[] = [];
  const { where } = filterTerms(filter, params);
  return { sql: `SELECT COUNT(*) AS count FROM records WHERE ${where.join(" AND ")}`, params };
}

/**
 * Counts the records a filter matches by a field's value: a `key` column holding the value as JSON
 * text, SQL NULL for records without a single value, and a `count` column. Grouping by the JSON
 * text, not the SQL value, keeps types apart: `json_extract` reads `true` as 1 and `null` as NULL.
 */
export function countRecordsBy(filter: RecordFilter, fieldName: string): Sql {
  const params: SqlValue[] = [];
  const { where, field } = filterTerms(filter, params);
  const { rank, json } = field(fieldName);
  return {
    sql:
      `SELECT CASE WHEN ${rank} IS NULL THEN NULL ELSE ${json} END AS key, COUNT(*) AS count ` +
      `FROM records WHERE ${where.join(" AND ")} GROUP BY key`,
    params,
  };
}

/** The records that sort after `position`, or before it when descending. */
function continuation(
  field: FieldSql,
  direction: Order["direction"],
  [value, id]: SortPosition,
  params: SqlValue[],
): string {
  const operator = direction === "desc" ? "<" : ">";
  // Null and each boolean are alone in their rank, so the entity ID breaks the tie. The value is
  // left out of the comparison there too, since SQL NULL compares as unknown.
  if (value === null || typeof value === "boolean") {
    params.push(id);
    return `(${field.rank}, id) ${operator} (${rankOf(value)}, ?)`;
  }
  const placeholder = bind(value, params);
  params.push(id);
  return `(${field.rank}, ${field.value}, id) ${operator} (${rankOf(value)}, ${placeholder}, ?)`;
}

/**
 * A field as SQL: its JSON type, its type in the engine's sort order (NULL when it holds no single
 * value), its value, its value as JSON text, and its JSON path in `records.value`.
 */
type FieldSql = { type: string; rank: string; value: string; json: string; path: string };

function jsonField(name: string): FieldSql {
  if (name.includes('"')) throw new TypeError(`Field names may not hold a double quote: ${name}`);
  const path = `'$."${name.replaceAll("'", "''")}"'`;
  const type = `json_type(value, ${path})`;
  return {
    type,
    rank:
      `CASE ${type} WHEN 'null' THEN 0 WHEN 'false' THEN 1 WHEN 'true' THEN 2 ` +
      `WHEN 'integer' THEN 3 WHEN 'real' THEN 3 WHEN 'text' THEN 4 END`,
    value: `json_extract(value, ${path})`,
    json: `value -> ${path}`,
    path,
  };
}

/**
 * The key field: always the entity ID, which is text. Its rank is written as an expression, since
 * ORDER BY reads a bare integer as a column number.
 */
const keyField: FieldSql = {
  type: "'text'",
  rank: "(4 + 0)",
  value: "id",
  json: "json_quote(id)",
  path: "'$'",
};

function rankOf(value: QueryScalar): number {
  if (value === null) return 0;
  if (typeof value === "boolean") return value ? 2 : 1;
  return typeof value === "number" ? 3 : 4;
}

/**
 * Binds a string or number as SQLite reads it from a record and returns its placeholder. A whole
 * number beyond safe integers is bound as the JSON text a record holds for it, read the same way:
 * JavaScript prints 2 ** 60 as 1152921504606847000, which SQLite reads as that exact integer, and
 * SQLite's wasm would bind 1e21 as a 64-bit integer, which wraps.
 */
function bind(value: string | number, params: SqlValue[]): string {
  if (typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value)) {
    params.push(JSON.stringify(value));
    return "json_extract(?, '$')";
  }
  params.push(value);
  return "?";
}

function equals(field: FieldSql, value: QueryScalar, params: SqlValue[]): string {
  if (value === null || typeof value === "boolean") return `${field.rank} = ${rankOf(value)}`;
  return `(${field.rank} = ${rankOf(value)} AND ${field.value} = ${bind(value, params)})`;
}

const rangeOperators = { lt: "<", lte: "<=", gt: ">", gte: ">=" } as const;

function compile(
  condition: Expression,
  field: (name: string) => FieldSql,
  params: SqlValue[],
): string {
  switch (condition.kind) {
    case "and":
    case "or": {
      const joined = condition.conditions.map((child) => compile(child, field, params));
      return `(${joined.join(` ${condition.kind.toUpperCase()} `)})`;
    }
    case "eq":
      return equals(field(condition.field), condition.value, params);
    case "ne": {
      const target = field(condition.field);
      return `(${target.rank} IS NOT NULL AND NOT ${equals(target, condition.value, params)})`;
    }
    case "lt":
    case "lte":
    case "gt":
    case "gte": {
      const { rank, value } = field(condition.field);
      // The parser only lets strings and finite numbers through.
      const placeholder = bind(condition.value as string | number, params);
      return `(${rank} = ${rankOf(condition.value)} AND ${value} ${rangeOperators[condition.kind]} ${placeholder})`;
    }
    case "has": {
      const { type, path } = field(condition.field);
      const { value } = condition;
      let member: string;
      if (value === null) member = "each.type = 'null'";
      else if (typeof value === "boolean") member = `each.type = '${value}'`;
      else if (typeof value === "number")
        member = `each.type IN ('integer', 'real') AND each.atom = ${bind(value, params)}`;
      else member = `each.type = 'text' AND each.atom = ${bind(value, params)}`;
      // Qualified, as json_each has a `value` column of its own.
      return `(${type} = 'array' AND EXISTS (SELECT 1 FROM json_each(records.value, ${path}) AS each WHERE ${member}))`;
    }
    case "contains": {
      const { type, value } = field(condition.field);
      // The parser lowercases the text, so only the record's value is lowered here.
      params.push(String(condition.value));
      return `(${type} = 'text' AND instr(unicode_lower(${value}), ?) > 0)`;
    }
    default:
      return absurd(condition);
  }
}
