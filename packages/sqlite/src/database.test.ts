import { afterEach, describe, expect, test } from "vite-plus/test";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { database } from "./database";
import { openDatabase } from "./index";
import { runOwner } from "./owner";
import type { Files } from "./owner";
import { channelName, clientLock, parseMessage } from "./protocol";
import type { Message } from "./protocol";
import { openConnection } from "./sql";
import { tabLink } from "./tab";
import type { TabLink } from "./tab";
import type { Database, SqlValue } from "./types";

// Each "tab" is a client and a candidate owner in this process. Node has SQLite in memory only, so
// every owner starts with an empty database: that the data outlives an owner is OPFS's, and
// `pnpm test:browser`'s to check.
const sqlite3 = await sqlite3InitModule();
const memoryFiles = async (): Promise<Files> => ({
  open: () => openConnection(sqlite3, new sqlite3.oo1.DB(":memory:")),
  delete: async () => {},
});

function tab(name: string, acquire: () => Promise<Files> = memoryFiles): Promise<TabLink> {
  return tabLink({
    name,
    locks: navigator.locks,
    startOwner(onFailure) {
      const stop = new AbortController();
      runOwner({ name, locks: navigator.locks, acquire, signal: stop.signal }).catch(
        (error: unknown) => onFailure(error instanceof Error ? error : new Error(String(error))),
      );
      return () => stop.abort();
    },
  });
}

const opened: Database[] = [];
afterEach(async () => {
  for (const db of opened.splice(0)) await db.close();
});
async function open(link: Promise<TabLink>): Promise<Database> {
  const db = database(await link);
  opened.push(db);
  return db;
}

const createTable = (db: Database) =>
  db.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value ANY)");
const put = (db: Database, key: string, value: SqlValue) =>
  db.exec("INSERT OR REPLACE INTO kv VALUES (?, ?)", [key, value]);
const get = async (db: Database, key: string) =>
  (await db.exec("SELECT value FROM kv WHERE key = ?", [key]))[0]?.value;

/** What every database must do, whether in memory or shared between tabs. */
function testDatabase(label: string, openOne: () => Promise<Database>) {
  describe(label, () => {
    test("values of every type round-trip, in rows keyed by column", async () => {
      const db = await openOne();
      await createTable(db);
      const blob = new Uint8Array([1, 2, 3]);
      await db.transaction(async (tx) => {
        await tx.exec("INSERT INTO kv VALUES ('text', 'héllo')");
        await tx.exec("INSERT INTO kv VALUES (?, ?)", ["int", 42]);
        await tx.exec("INSERT INTO kv VALUES (?, ?)", ["real", 1.5]);
        await tx.exec("INSERT INTO kv VALUES (?, ?)", ["big", 2n ** 60n]);
        await tx.exec("INSERT INTO kv VALUES (?, ?)", ["null", null]);
        await tx.exec("INSERT INTO kv VALUES (?, ?)", ["blob", blob]);
      });
      expect(await db.exec("SELECT key, value FROM kv ORDER BY key")).toEqual([
        { key: "big", value: 2n ** 60n },
        { key: "blob", value: blob },
        { key: "int", value: 42 },
        { key: "null", value: null },
        { key: "real", value: 1.5 },
        { key: "text", value: "héllo" },
      ]);
      expect(await db.exec("SELECT count(*) AS n, 1 FROM kv")).toEqual([{ n: 6, "1": 1 }]);
    });

    test("a statement without results returns no rows", async () => {
      const db = await openOne();
      expect(await createTable(db)).toEqual([]);
      expect(await put(db, "a", 1)).toEqual([]);
    });

    test("a throw rolls the transaction back", async () => {
      const db = await openOne();
      await createTable(db);
      await expect(
        db.transaction(async (tx) => {
          await tx.exec("INSERT INTO kv VALUES ('a', 1)");
          throw new Error("changed my mind");
        }),
      ).rejects.toThrow("changed my mind");
      expect(await get(db, "a")).toBeUndefined();
    });

    test("a failing statement rejects where it runs; rethrown, it rolls back", async () => {
      const db = await openOne();
      await createTable(db);
      await expect(
        db.transaction(async (tx) => {
          await tx.exec("INSERT INTO kv VALUES ('a', 1)");
          await tx.exec("INSERT INTO nowhere VALUES (1)");
        }),
      ).rejects.toThrow("no such table: nowhere");
      expect(await get(db, "a")).toBeUndefined();
    });

    test("a failing statement can be handled, and the rest commits", async () => {
      const db = await openOne();
      await createTable(db);
      await db.transaction(async (tx) => {
        await tx.exec("INSERT INTO kv VALUES ('a', 1)");
        await tx.exec("INSERT INTO nowhere VALUES (1)").catch(() => {});
        await tx.exec("INSERT INTO kv VALUES ('b', 2)");
      });
      expect(await db.exec("SELECT key FROM kv ORDER BY key")).toEqual([
        { key: "a" },
        { key: "b" },
      ]);
    });

    test("SQL with more than one statement is refused, so none is lost", async () => {
      const db = await openOne();
      await expect(db.exec("CREATE TABLE a (x); CREATE TABLE b (y)")).rejects.toThrow(
        "one SQL statement",
      );
      expect(await db.exec("SELECT name FROM sqlite_master")).toEqual([]);
      expect(await db.exec("SELECT 1 AS one; -- trailing comment")).toEqual([{ one: 1 }]);
    });

    test("once SQLite rolls a transaction back, its later statements are refused", async () => {
      const db = await openOne();
      await createTable(db);
      await put(db, "a", 1);
      const failure = db.transaction(async (tx) => {
        await tx.exec("INSERT INTO kv VALUES ('b', 2)");
        await tx.exec("INSERT OR ROLLBACK INTO kv VALUES ('a', 3)").catch(() => {});
        await tx.exec("INSERT INTO kv VALUES ('c', 4)");
      });
      await expect(failure).rejects.toThrow("already ended");
      expect(await db.exec("SELECT key FROM kv")).toEqual([{ key: "a" }]);
    });

    test("parameters SQLite cannot hold are refused without reaching it", async () => {
      const db = await openOne();
      await createTable(db);
      await expect(
        db.exec("INSERT INTO kv VALUES (?, ?)", ["flag", true as unknown as string]),
      ).rejects.toThrow("SQL parameters must be");
      expect(await db.exec("SELECT count(*) AS n FROM kv")).toEqual([{ n: 0 }]);
    });

    test("transactions run one at a time, in order", async () => {
      const db = await openOne();
      await createTable(db);
      await Promise.all([put(db, "n", 1), put(db, "n", 2), put(db, "n", 3)]);
      expect(await get(db, "n")).toBe(3);
    });

    test("unicode_lower lowers beyond ASCII", async () => {
      const db = await openOne();
      expect(await db.exec("SELECT unicode_lower('ÉCOLE İ') AS u, lower('É') AS l")).toEqual([
        { u: "école i̇", l: "É" },
      ]);
    });

    test("a closed database refuses transactions once those in flight have settled", async () => {
      const db = await openOne();
      await createTable(db);
      const writing = put(db, "a", 1);
      const closing = db.close();
      await expect(get(db, "a")).rejects.toThrow("closed");
      await writing;
      await closing;
    });
  });
}

testDatabase("in memory", async () => {
  const db = await openDatabase(":memory:");
  opened.push(db);
  return db;
});
testDatabase("through an owner tab", () => open(tab(crypto.randomUUID())));

test("each in-memory database is its own", async () => {
  const first = await openDatabase(":memory:");
  const second = await openDatabase(":memory:");
  opened.push(first, second);
  await createTable(first);
  await expect(get(second, "a")).rejects.toThrow("no such table: kv");
});

test("tabs on one name share the owner's database", async () => {
  const name = crypto.randomUUID();
  const first = await open(tab(name));
  const second = await open(tab(name));
  await createTable(first);
  await put(first, "a", 1);
  expect(await get(second, "a")).toBe(1);
  await second.exec("DELETE FROM kv WHERE key = 'a'");
  expect(await get(first, "a")).toBeUndefined();
});

test("a tab that goes away mid-transaction is rolled back and stops holding up the others", async () => {
  const name = crypto.randomUUID();
  const db = await open(tab(name));
  await createTable(db);
  const owner = await new Promise<string>((resolve) => {
    const channel = new BroadcastChannel(channelName(name));
    channel.onmessage = ({ data }: MessageEvent) => {
      const message = parseMessage(data);
      if (message?.kind === "owner") {
        channel.close();
        resolve(message.owner);
      }
    };
    channel.postMessage({ kind: "who-owns" } satisfies Message);
  });
  // A tab whose page vanishes after writing: it holds its lock while it lives, as a client does.
  const client = crypto.randomUUID();
  let vanish!: () => void;
  await new Promise<void>((held) => {
    void navigator.locks.request(clientLock(client), () => {
      held();
      return new Promise<void>((resolve) => (vanish = resolve));
    });
  });
  const channel = new BroadcastChannel(channelName(name));
  const begin: Message = { kind: "request", owner, client, id: 0, request: { kind: "begin" } };
  const insert: Message = {
    kind: "request",
    owner,
    client,
    id: 1,
    request: {
      kind: "run",
      tx: 0,
      operation: { sql: "INSERT INTO kv VALUES ('lost', 1)", params: [] },
    },
  };
  channel.postMessage(begin);
  channel.postMessage(insert);
  const writing = put(db, "after", 1);
  vanish();
  channel.close();
  await writing;
  expect(await db.exec("SELECT key FROM kv")).toEqual([{ key: "after" }]);
});

test("when the owning tab closes, another takes over and its transactions in flight fail", async () => {
  const name = crypto.randomUUID();
  const owning = database(await tab(name));
  const other = await open(tab(name));
  await createTable(other);
  await expect(
    other.transaction(async (tx) => {
      await tx.exec("SELECT 1");
      await owning.close();
      await tx.exec("INSERT INTO kv VALUES ('a', 1)");
    }),
  ).rejects.toThrow("closed during this transaction, so none of it was saved");
  // The new owner started with an empty in-memory database; OPFS keeps the data in a browser.
  await createTable(other);
  await put(other, "b", 2);
  expect(await get(other, "b")).toBe(2);
});

test("a transaction begun as the owning tab closes runs on the next owner", async () => {
  const name = crypto.randomUUID();
  const owning = database(await tab(name));
  const other = await open(tab(name));
  const closing = owning.close();
  await createTable(other);
  await put(other, "a", 1);
  await closing;
  expect(await get(other, "a")).toBe(1);
});

test("opening rejects when this tab cannot open the database", async () => {
  const failing = tab(crypto.randomUUID(), () =>
    Promise.reject(new Error("Missing required OPFS APIs.")),
  );
  await expect(failing).rejects.toThrow("Missing required OPFS APIs.");
});

test("deleting empties the database for every tab", async () => {
  const name = crypto.randomUUID();
  let wiped = false;
  const files = async (): Promise<Files> => ({
    open: () => openConnection(sqlite3, new sqlite3.oo1.DB(":memory:")),
    delete: async () => {
      wiped = true;
    },
  });
  const first = await open(tab(name, files));
  const second = await open(tab(name, files));
  await createTable(first);
  await put(first, "a", 1);
  await (await tab(name, files)).wipe();
  expect(wiped).toBe(true);
  await expect(get(second, "a")).rejects.toThrow("no such table: kv");
  await createTable(second);
  await put(first, "b", 2);
  expect(await get(second, "b")).toBe(2);
});

test("a file name is refused outside a browser, and a path with directories anywhere", async () => {
  await expect(openDatabase("notes.sqlite3")).rejects.toThrow("needs a browser");
  await expect(openDatabase("../notes.sqlite3")).rejects.toThrow("without directories");
  await expect(openDatabase("")).rejects.toThrow('":memory:" or a file name');
});
