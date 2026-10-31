import { afterEach, expect, test } from "vite-plus/test";
import { openDatabase } from "@byearlybird/sqlite";
import type { Database } from "@byearlybird/sqlite";
import { absurd } from "@studio/utils";
import { parseWhere, readCount, readCountBy } from "./query";
import type { Expression, QueryScalar } from "./query";
import { SCHEMA, selectRecords } from "./sql";
import type { Order, RecordQuery, SortPosition } from "./sql";
import { canonicalJSON } from "./storage";
import type { JsonObject, JsonValue } from "./storage";

const opened: Database[] = [];
afterEach(async () => {
  for (const db of opened.splice(0)) await db.close();
});

async function seed(records: readonly JsonObject[]): Promise<Database> {
  const db = await openDatabase(":memory:");
  opened.push(db);
  for (const statement of SCHEMA) await db.exec(statement);
  await db.transaction(async (tx) => {
    for (const record of records)
      await tx.exec("INSERT INTO records VALUES (?, ?, ?)", [
        "items",
        record.id as string,
        canonicalJSON(record),
      ]);
    // Another collection's records never match.
    await tx.exec("INSERT INTO records VALUES ('others', 'r000', '{}')");
  });
  return db;
}

async function select(db: Database, query: RecordQuery): Promise<JsonObject[]> {
  const { sql, params } = selectRecords(query);
  const rows = await db.exec(sql, params);
  return rows.map((row) => JSON.parse(row.value as string) as JsonObject);
}

// The engine's rules, written out in JavaScript: what the compiled SQL must return.
const isScalar = (value: JsonValue | undefined): value is QueryScalar =>
  value === null || ["string", "number", "boolean"].includes(typeof value);
const rankOf = (value: QueryScalar) =>
  value === null ? 0 : value === false ? 1 : value === true ? 2 : typeof value === "number" ? 3 : 4;

function matches(condition: Expression, record: JsonObject): boolean {
  if (condition.kind === "and")
    return condition.conditions.every((child) => matches(child, record));
  if (condition.kind === "or") return condition.conditions.some((child) => matches(child, record));
  if (!Object.hasOwn(record, condition.field)) return false;
  const actual = record[condition.field];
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
    case "gte": {
      if (typeof actual !== typeof value || !["string", "number"].includes(typeof actual))
        return false;
      const [left, right] = [actual as string | number, value as string | number];
      if (kind === "lt") return left < right;
      if (kind === "lte") return left <= right;
      if (kind === "gt") return left > right;
      return left >= right;
    }
    default:
      return absurd(kind);
  }
}

function compare(left: [QueryScalar, string], right: [QueryScalar, string]): number {
  const rank = rankOf(left[0]) - rankOf(right[0]);
  if (rank) return rank;
  const [a, b] = [left[0] as string | number, right[0] as string | number];
  if (a !== b) return a < b ? -1 : 1;
  return left[1] < right[1] ? -1 : left[1] > right[1] ? 1 : 0;
}

function reference(
  records: readonly JsonObject[],
  condition: Expression | undefined,
  order: Order | undefined,
): JsonObject[] {
  const matching = records.filter((record) => !condition || matches(condition, record));
  const id = (record: JsonObject) => record.id as string;
  if (!order) return matching.sort((a, b) => (id(a) < id(b) ? -1 : 1));
  const sign = order.direction === "asc" ? 1 : -1;
  return matching
    .filter((record) => isScalar(record[order.field]))
    .sort(
      (a, b) =>
        sign *
        compare([a[order.field] as QueryScalar, id(a)], [b[order.field] as QueryScalar, id(b)]),
    );
}

/** A seeded generator, so a failure reproduces. */
function random(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
}

// Values of every type, so comparisons and sorts meet each type's rules. Strings stay below U+E000,
// where UTF-8 and UTF-16 order agree; 1e21 is beyond 64-bit integers, and 2 ** 60 beyond safe ones.
const scalars: QueryScalar[] = [
  null,
  true,
  false,
  0,
  -1.5,
  2,
  10,
  2 ** 60,
  1e21,
  "",
  "a",
  "B",
  "b",
  "Ébc",
  "ab c",
];

function generate(count: number): JsonObject[] {
  const next = random(7);
  const pick = <T>(values: readonly T[]) => values[Math.floor(next() * values.length)]!;
  const value = (): JsonValue | undefined =>
    next() < 0.1 ? undefined : next() < 0.1 ? [pick(scalars)] : pick(scalars);
  return Array.from({ length: count }, (_, i) => {
    const record: JsonObject = {
      id: `r${String(i).padStart(3, "0")}`,
      list: pick(["a", "b", "c", 1, null]),
      tags:
        next() < 0.8
          ? Array.from({ length: Math.floor(next() * 3) }, () => pick(scalars))
          : pick(scalars),
    };
    for (const field of ["rank", "title"]) {
      const generated = value();
      if (generated !== undefined) record[field] = generated;
    }
    return record;
  });
}

function queries(): { where?: unknown; order?: Order }[] {
  const list: { where?: unknown; order?: Order }[] = [{}];
  for (const field of ["list", "rank", "title"]) {
    for (const scalar of scalars) {
      list.push({ where: { [field]: scalar } }, { where: { [field]: { ne: scalar } } });
      if (typeof scalar === "number" || typeof scalar === "string")
        for (const operator of ["lt", "lte", "gt", "gte"])
          list.push({ where: { [field]: { [operator]: scalar } } });
    }
    for (const direction of ["asc", "desc"] as const) {
      const order = { field, direction };
      list.push(
        { order },
        { where: { list: "a" }, order },
        { where: { [field]: { gte: 0 } }, order },
      );
    }
  }
  for (const scalar of scalars) list.push({ where: { tags: { has: scalar } } });
  list.push(
    { where: { title: { contains: "b" } } },
    { where: { title: { contains: "éB" } } },
    { where: { title: { contains: "" } } },
    { where: [{ list: "a" }, { rank: { gt: 1 } }] },
    { where: { list: "b", rank: 2 } },
    { where: { "it's": 1 } },
  );
  return list;
}

const parse = (where: unknown) => (where === undefined ? undefined : parseWhere(where));
const recordQuery = (
  condition: Expression | undefined,
  order: Order | undefined,
  limit?: number,
): RecordQuery => ({ collection: "items", key: "id", condition, order, after: undefined, limit });

test("queries return what the engine's rules return, for values of every type", async () => {
  const records = generate(300);
  const db = await seed(records);
  for (const { where, order } of queries()) {
    const condition = parse(where);
    const expected = reference(records, condition, order);
    expect([where, order, await select(db, recordQuery(condition, order))]).toEqual([
      where,
      order,
      expected,
    ]);
    expect(await select(db, recordQuery(condition, order, 5))).toEqual(expected.slice(0, 5));
  }
});

test("pages continue after the last record of the one before", async () => {
  const records = generate(120);
  const db = await seed(records);
  for (const { where, order } of queries()) {
    const condition = parse(where);
    const pages: JsonObject[] = [];
    let page: JsonObject[];
    let last: JsonObject | undefined;
    do {
      const id = last?.id as string;
      const query: RecordQuery = order
        ? {
            collection: "items",
            key: "id",
            condition,
            order,
            after: last && ([last[order.field] as QueryScalar, id] satisfies SortPosition),
            limit: 7,
          }
        : { collection: "items", key: "id", condition, order, after: last && id, limit: 7 };
      page = await select(db, query);
      pages.push(...page);
      last = page.at(-1);
    } while (page.length === 7);
    expect([where, order, pages]).toEqual([where, order, reference(records, condition, order)]);
  }
});

test("counts match the records queries return, grouped by values of every type", async () => {
  const records = generate(300);
  const db = await seed(records);
  for (const { where } of queries()) {
    const expected = reference(records, parse(where), undefined);
    const options = where === undefined ? undefined : { where: where as never };
    expect([where, await readCount(db, "items", options, "id")]).toEqual([where, expected.length]);
    for (const field of ["id", "list", "rank", "title", "tags"]) {
      const grouped = new Map<JsonValue | undefined, number>();
      for (const record of expected) {
        const value = isScalar(record[field]) ? record[field] : undefined;
        grouped.set(value, (grouped.get(value) ?? 0) + 1);
      }
      expect([where, field, await readCountBy(db, "items", field, options, "id")]).toEqual([
        where,
        field,
        grouped,
      ]);
    }
  }
});

test("a field name holding a double quote is refused", () => {
  expect(() => selectRecords(recordQuery(parseWhere({ 'a"b': 1 }), undefined))).toThrow(
    "double quote",
  );
});
