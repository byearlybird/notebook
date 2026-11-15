import { describe, expect, test } from "vite-plus/test";
import { openMemoryDatabase } from "./storage-memory";
import type { Database, Transaction } from "./sqlite";
import { tauriStorage } from "./storage-tauri";
import type { Invoke } from "./storage-tauri";

// `tauriStorage` against a stand-in for `tauri-plugin-sqlite` that answers the same commands from
// SQLite in memory, failing with strings as the plugin does. The plugin's own tests
// (`plugins/tauri-plugin-sqlite/store`) cover the files.
async function fakePlugin(): Promise<{ invoke: Invoke; commands: string[]; db: Database }> {
  const db = openMemoryDatabase();
  const commands: string[] = [];
  let open: { tx: Transaction; end: (commit: boolean) => Promise<void> } | undefined;
  let nextID = 1;

  function begin(): Promise<number> {
    return new Promise((begun) => {
      let finish!: (commit: boolean) => void;
      const finished = new Promise<boolean>((resolve) => (finish = resolve));
      const settled = db
        .transaction(async (tx) => {
          open = {
            tx,
            end: (commit) => {
              finish(commit);
              return settled;
            },
          };
          begun(nextID++);
          if (!(await finished)) throw new Error("Rolled back");
        })
        .catch(() => {});
    });
  }

  const invoke: Invoke = async (command, args) => {
    const name = command.replace("plugin:sqlite|", "");
    commands.push(name);
    try {
      switch (name) {
        case "open":
          return undefined;
        case "begin":
          if (open) throw new Error("A SQLite transaction is already open");
          return await begin();
        case "exec": {
          if (!open) throw new Error("No such SQLite transaction is open");
          const rows = await open.tx.exec(args.sql as string, args.params as []);
          const columns = Object.keys(rows[0] ?? {});
          return { columns, rows: rows.map((row) => columns.map((column) => row[column])) };
        }
        case "commit":
        case "rollback": {
          const ending = open;
          open = undefined;
          return await ending?.end(name === "commit");
        }
        default:
          throw new Error(`Unknown command ${name}`);
      }
    } catch (error) {
      throw error instanceof Error ? error.message : error;
    }
  };
  return { invoke, commands, db };
}

async function openNotes() {
  const plugin = await fakePlugin();
  const storage = tauriStorage({ name: "notes", invoke: plugin.invoke });
  const db = await storage.open();
  await db.exec("CREATE TABLE notes (id TEXT PRIMARY KEY, value ANY)");
  const ids = async () => (await db.exec("SELECT id FROM notes ORDER BY id")).map((row) => row.id);
  return { ...plugin, storage, db, ids };
}

describe("tauri storage", () => {
  test("opening rolls back what a reloaded page left, before any transaction", async () => {
    const { commands } = await openNotes();
    expect(commands.slice(0, 2)).toEqual(["open", "begin"]);
  });

  test("a transaction commits its statements together", async () => {
    const { db, ids } = await openNotes();
    await db.transaction(async (tx) => {
      await tx.exec("INSERT INTO notes VALUES (?, ?)", ["a", 1]);
      await tx.exec("INSERT INTO notes VALUES (?, ?)", ["b", null]);
    });
    expect(await ids()).toEqual(["a", "b"]);
  });

  test("a transaction that throws changes nothing", async () => {
    const { db, ids } = await openNotes();
    const failure = new Error("Rolled back");
    await expect(
      db.transaction(async (tx) => {
        await tx.exec("INSERT INTO notes VALUES ('a', 1)");
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(await ids()).toEqual([]);
  });

  test("a failing statement rejects with an error the transaction may handle", async () => {
    const { db, ids } = await openNotes();
    await db.transaction(async (tx) => {
      await tx.exec("INSERT INTO notes VALUES ('a', 1)");
      await expect(tx.exec("INSERT INTO notes VALUES ('a', 2)")).rejects.toBeInstanceOf(Error);
    });
    expect(await ids()).toEqual(["a"]);
  });

  test("transactions of every handle run one at a time, in the order begun", async () => {
    const { db, storage } = await openNotes();
    const second = await storage.open();
    const order: string[] = [];
    const run = (handle: Database, name: string) =>
      handle.transaction(async (tx) => {
        order.push(`${name} begins`);
        await tx.exec("INSERT INTO notes VALUES (?, 0)", [name]);
        order.push(`${name} ends`);
      });
    await Promise.all([run(db, "a"), run(second, "b"), run(db, "c")]);
    expect(order).toEqual(["a begins", "a ends", "b begins", "b ends", "c begins", "c ends"]);
  });

  test("a value JSON would change on the way is refused before it is sent", async () => {
    const { db, commands } = await openNotes();
    const sent = commands.length;
    for (const value of [new Uint8Array([1]), 2n ** 60n, Number.NaN, Infinity])
      await expect(db.exec("SELECT ?", [value])).rejects.toBeInstanceOf(TypeError);
    expect(commands.slice(sent).filter((command) => command === "exec")).toEqual([]);
  });

  test("close waits for transactions begun, then refuses more", async () => {
    const { db, storage } = await openNotes();
    const writing = db.exec("INSERT INTO notes VALUES ('a', 1)");
    await db.close();
    await writing;
    await expect(db.exec("SELECT 1")).rejects.toThrow("closed");
    const reopened = await storage.open();
    expect(await reopened.exec("SELECT id FROM notes")).toEqual([{ id: "a" }]);
  });
});
