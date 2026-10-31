import { Database as BunDatabase } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, expect, test } from "vite-plus/test";
import type { Database } from "@byearlybird/sqlite";
import { bunStorage } from "./storage-bun";
import { testStorage } from "./storage-conformance";

const dir = mkdtempSync(join(tmpdir(), "starling-bun-storage-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const freshPath = () => join(dir, `${crypto.randomUUID()}.sqlite3`);

testStorage("bun", bunStorage({ path: freshPath() }));

const opened: Database[] = [];
afterEach(async () => {
  for (const db of opened.splice(0)) await db.close();
});
async function open(path: string): Promise<Database> {
  const db = await bunStorage({ path }).open();
  opened.push(db);
  await db.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value ANY)");
  return db;
}

test("handles on one file take turns, though each awaits mid-transaction", async () => {
  const path = freshPath();
  const first = await open(path);
  const second = await open(path);
  await Promise.all([
    first.transaction(async (tx) => {
      await tx.exec("INSERT INTO kv VALUES ('a', 1)");
      await tx.exec("INSERT INTO kv VALUES ('b', 1)");
    }),
    second.exec("INSERT INTO kv VALUES ('c', 2)"),
  ]);
  expect(await second.exec("SELECT key FROM kv ORDER BY key")).toEqual([
    { key: "a" },
    { key: "b" },
    { key: "c" },
  ]);
});

test("another connection to an open file is refused as locked", async () => {
  const path = freshPath();
  await open(path);
  const other = new BunDatabase(path);
  try {
    expect(() => other.query("SELECT * FROM kv").all()).toThrow("locked");
  } finally {
    other.close();
  }
});

test("once SQLite rolls a transaction back, its later statements are refused", async () => {
  const db = await open(freshPath());
  await db.exec("INSERT INTO kv VALUES ('a', 1)");
  const failure = db.transaction(async (tx) => {
    await tx.exec("INSERT INTO kv VALUES ('b', 2)");
    await tx.exec("INSERT OR ROLLBACK INTO kv VALUES ('a', 3)").catch(() => {});
    await tx.exec("INSERT INTO kv VALUES ('c', 4)");
  });
  await expect(failure).rejects.toThrow("already ended");
  expect(await db.exec("SELECT key FROM kv")).toEqual([{ key: "a" }]);
});

test("SQL holding several statements is refused; semicolons within one are not", async () => {
  const db = await open(freshPath());
  await expect(db.exec("SELECT ? AS n; SELECT 2", [1])).rejects.toThrow("one SQL statement");
  expect(await db.exec("SELECT 'a;b' AS text, ? AS n; -- a comment; still one", [1])).toEqual([
    { text: "a;b", n: 1 },
  ]);
  await db.exec(
    "CREATE TRIGGER doubled AFTER INSERT ON kv BEGIN UPDATE kv SET value = value * 2 WHERE key = new.key; END",
  );
  await db.exec("INSERT INTO kv VALUES ('a', 2)");
  expect(await db.exec("SELECT value FROM kv")).toEqual([{ value: 4 }]);
});

test("parameters SQLite cannot hold are refused", async () => {
  const db = await open(freshPath());
  await expect(
    db.exec("INSERT INTO kv VALUES (?, ?)", ["flag", true as unknown as string]),
  ).rejects.toThrow("SQL parameters must be");
});
