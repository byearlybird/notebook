import * as ids from "@byearlybird/starling-protocol/test-utils";
import type { Database } from "@byearlybird/sqlite";
import { describe, expect, test, vi } from "vite-plus/test";
import {
  openStorage,
  openTestDB,
  reopenDB,
  inspectStorage,
  testDB,
  on,
  receive,
  create,
  update,
  increment,
  remove,
} from "./test-utils";
import type { Note, Task } from "./test-utils";
import { noteSchema } from "./test-utils";
import { collection, createDB, s, SchemaError } from "./database";
import type { DB } from "./database";

/** `storage`, with every statement that `fails` names rejecting while it does. */
function failing(storage: Database, fails: (sql: string) => boolean): Database {
  const exec =
    (run: Database["exec"]): Database["exec"] =>
    (sql, params) =>
      fails(sql) ? Promise.reject(new Error(`Failed: ${sql}`)) : run(sql, params);
  return {
    exec: exec((sql, params) => storage.exec(sql, params)),
    transaction: (run) =>
      storage.transaction((tx) => run({ exec: exec((sql, params) => tx.exec(sql, params)) })),
    close: () => storage.close(),
  };
}

describe("atomic derived state", () => {
  test(`metadata write failure rolls back state, outbox and cursor`, async () => {
    const { db, storage } = await testDB();
    await db.insert("notes", { id: "a", title: "Before" });
    const before = await inspectStorage(storage).dump();
    let fail = true;
    const faulty = openTestDB(
      failing(storage, (sql) => fail && sql.startsWith("INSERT OR REPLACE INTO meta")),
    );
    let notifications = 0;
    faulty.subscribe(
      on("notes", () => {
        notifications++;
      }),
    );
    await expect(faulty.delete("notes", "a")).rejects.toThrow("INTO meta");
    await expect(receive(faulty["~sync"], remove("a"))).rejects.toThrow("INTO meta");
    expect(await inspectStorage(storage).dump()).toEqual(before);
    expect(await faulty.query("notes")).toEqual([{ id: "a", title: "Before" }]);
    expect(notifications).toBe(0);
    fail = false;
    await faulty.delete("notes", "a");
    expect(await faulty.query("notes")).toEqual([]);
    expect(notifications).toBe(1);
    await faulty.close();
  });
});

describe("transactions", () => {
  test("rejected writes leave state and the outbox unchanged", async () => {
    const { storage, db } = await testDB();

    await db.insert("notes", { id: "note-1", title: "First" });
    const stored = inspectStorage(storage);
    const dump = stored.dump;
    const before = await dump();

    await expect(db.insert("notes", { id: "note-1", title: "Duplicate" })).rejects.toThrow(
      "Record already exists",
    );
    await expect(db.update("notes", "missing", { title: "Missing" })).rejects.toThrow(
      "Record does not exist",
    );
    expect(await dump()).toEqual(before);

    await db.delete("notes", "note-1");
    const deleted = await dump();
    await expect(db.insert("notes", { id: "note-1", title: "Reused" })).rejects.toThrow(
      "cannot be reused",
    );
    await db.delete("notes", "note-1");
    expect(await dump()).toEqual(deleted);
    expect(await db.query("notes")).toEqual([]);
    expect((await stored.getMeta()).nextMutationID).toBe(3);
    expect(await stored.countEntities()).toBe(1);
    await db.insert("tasks", { id: "note-1", title: "Different collection" });
    expect(await db.get("tasks", "note-1")).toEqual({
      id: "note-1",
      title: "Different collection",
    });
  });

  test("concurrent inserts for one ID commit only one record", async () => {
    const { storage, db } = await testDB();
    const results = await Promise.allSettled([
      db.insert("notes", { id: "note-1", title: "First" }),
      db.insert("notes", { id: "note-1", title: "Second" }),
    ]);

    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
    const stored = inspectStorage(storage);
    expect((await stored.getMeta()).nextMutationID).toBe(2);
    expect(await stored.countEntities()).toBe(1);
    expect(await db.query("notes")).toEqual([{ id: "note-1", title: "First" }]);
  });

  test("attempted ID reuse poisons a transaction and rolls back its other writes", async () => {
    const { db, storage } = await testDB();
    await db.insert("notes", { id: "a", title: "Original", done: true });
    const before = await inspectStorage(storage).dump();
    await expect(
      db.transaction(async (tx) => {
        await tx.delete("notes", "a");
        await tx.insert("notes", { id: "other", title: "Rolled back" });
        await tx.insert("notes", { id: "a", title: "Reused" }).catch(() => {});
      }),
    ).rejects.toThrow("cannot be reused");
    expect(await inspectStorage(storage).dump()).toEqual(before);
    expect(await db.get("notes", "a")).toEqual({ id: "a", title: "Original", done: true });
    expect(await db.get("notes", "other")).toBeUndefined();
    await db.delete("notes", "never-created");
    await expect(db.insert("notes", { id: "never-created", title: "Reused" })).rejects.toThrow(
      "cannot be reused",
    );
  });

  test("transaction reads its writes and commits one ordered batch", async () => {
    const { storage, db } = await testDB();

    const matching = await db.transaction(async (tx) => {
      await tx.insert("notes", { id: "first", title: "First", done: false });
      await tx.insert("tasks", { id: "task", title: "Task" });
      await tx.update("notes", "first", { done: true });
      await tx.insert("notes", { id: "second", title: "Second", done: true });
      expect(await tx.query("notes", { where: { done: true } })).toEqual([
        { id: "first", title: "First", done: true },
        { id: "second", title: "Second", done: true },
      ]);
      await tx.delete("notes", "first");
      return await tx.query("notes");
    });

    expect(matching).toEqual([{ id: "second", title: "Second", done: true }]);
    expect(await db.query("notes")).toEqual(matching);
    const stored = inspectStorage(storage);
    expect(await stored.countEntities()).toBe(3);
    // The whole transaction is one outbox entry.
    expect((await stored.getMeta()).nextMutationID).toBe(2);
    expect(await stored.countPending()).toBe(1);
  });

  test("keyed transaction reads follow queued writes and roll back invalid lookups", async () => {
    const { db } = await testDB();
    await db.transaction(async (tx) => {
      const [, inserted] = await Promise.all([
        tx.insert("notes", { id: "a", title: "Inserted" }),
        tx.get("notes", "a"),
      ]);
      expect(inserted).toEqual({ id: "a", title: "Inserted" });
      await tx.update("notes", "a", { title: "Updated" });
      expect(await tx.get("notes", "a")).toEqual({ id: "a", title: "Updated" });
      await tx.delete("notes", "a");
      expect(await tx.get("notes", "a")).toBeUndefined();
      await tx.insert("notes", { id: "b", title: "Replacement" });
      expect(await tx.get("notes", "b")).toEqual({ id: "b", title: "Replacement" });
    });
    await expect(
      db.transaction(async (tx) => {
        await tx.update("notes", "b", { title: "Rolled back" });
        await tx.get("notes", 1 as never).catch(() => {});
      }),
    ).rejects.toThrow("Record ID must be a string");
    expect(await db.get("notes", "a")).toBeUndefined();
    expect(await db.get("notes", "b")).toEqual({ id: "b", title: "Replacement" });
    const handle = await db.transaction((tx) => tx);
    await expect(handle.get("notes", "a")).rejects.toThrow("callback has finished");
  });

  test("state tells live, deleted and absent IDs apart, following queued writes", async () => {
    const { db } = await testDB();
    expect(await db.state("notes", "a")).toEqual({ kind: "absent" });
    await db.transaction(async (tx) => {
      const [, inserted] = await Promise.all([
        tx.insert("notes", { id: "a", title: "Inserted" }),
        tx.state("notes", "a"),
      ]);
      expect(inserted).toEqual({ kind: "live", record: { id: "a", title: "Inserted" } });
      await tx.delete("notes", "a");
      expect(await tx.state("notes", "a")).toEqual({ kind: "deleted" });
      expect(await tx.state("notes", "b")).toEqual({ kind: "absent" });
    });
    expect(await db.read((tx) => tx.state("notes", "a"))).toEqual({ kind: "deleted" });
    await expect(
      db.transaction(async (tx) => {
        await tx.insert("notes", { id: "b", title: "Rolled back" });
        await tx.state("notes", 1 as never).catch(() => {});
      }),
    ).rejects.toThrow("Record ID must be a string");
    expect(await db.state("notes", "b")).toEqual({ kind: "absent" });
    await expect(db.state("missing" as never, "a")).rejects.toThrow("Unknown collection");
  });

  test("transaction aborts every write when a later operation fails", async () => {
    const { storage, db } = await testDB();
    await db.insert("notes", { id: "existing", title: "Existing" });
    let notifications = 0;
    db.subscribe(
      on("notes", () => {
        notifications++;
      }),
    );

    await expect(
      db.transaction(async (tx) => {
        await tx.insert("notes", { id: "new", title: "New" });
        await tx.update("notes", "missing", { title: "Missing" });
      }),
    ).rejects.toThrow("Record does not exist");

    const stored = inspectStorage(storage);
    expect(await db.query("notes")).toEqual([{ id: "existing", title: "Existing" }]);
    expect(await stored.countEntities()).toBe(1);
    expect((await stored.getMeta()).nextMutationID).toBe(2);
    expect(notifications).toBe(0);

    await expect(
      db.transaction(async (tx) => {
        await tx.update("notes", "existing", { title: "Changed" });
        throw new Error("Cancel batch");
      }),
    ).rejects.toThrow("Cancel batch");
    expect(await db.query("notes")).toEqual([{ id: "existing", title: "Existing" }]);
    expect(await stored.countPending()).toBe(1);
    expect(notifications).toBe(0);
  });

  test("parallel calls on one transaction remain ordered", async () => {
    const { db } = await testDB();

    await db.transaction(async (tx) => {
      await Promise.all([
        tx.insert("notes", { id: "first", title: "First" }),
        tx.insert("notes", { id: "second", title: "Second" }),
      ]);
      expect(await tx.query("notes")).toEqual([
        { id: "first", title: "First" },
        { id: "second", title: "Second" },
      ]);
    });

    expect(
      (await db["~sync"].readPendingTransactions(0, 10)).map(({ mutationID, mutations }) => [
        mutationID,
        mutations.map(({ entityID }) => entityID),
      ]),
    ).toEqual([[1, ["first", "second"]]]);
  });

  test("a transaction too large to sync is rejected and changes nothing", async () => {
    const { storage, db } = await testDB();
    const before = await inspectStorage(storage).dump();
    // 600,000 characters, but 1.2 MB in UTF-8: over the limit only when measured in bytes.
    await expect(db.insert("notes", { id: "big", title: "é".repeat(600_000) })).rejects.toThrow(
      "a transaction can sync at most",
    );
    expect(await inspectStorage(storage).dump()).toEqual(before);
  });

  test("subscriptions hear each commit once, with the collections it changed", async () => {
    const { db } = await testDB();
    const notifications: string[][] = [];
    let observedNotes: Promise<Note[]> | undefined;
    const unsubscribe = db.subscribe((changed) => {
      notifications.push([...changed].sort());
      observedNotes = db.query("notes");
    });

    expect(notifications).toEqual([]);
    await db.transaction(async (tx) => {
      await tx.insert("notes", { id: "first", title: "First" });
      await tx.update("notes", "first", { title: "Updated" });
      await tx.insert("tasks", { id: "task", title: "Task" });
    });
    expect(notifications).toEqual([["notes", "tasks"]]);
    expect(await observedNotes).toEqual([{ id: "first", title: "Updated" }]);

    // Transactions that only read announce nothing.
    await db.transaction((tx) => tx.query("notes"));
    expect(notifications).toEqual([["notes", "tasks"]]);

    await db.insert("tasks", { id: "second", title: "Second" });
    expect(notifications).toEqual([["notes", "tasks"], ["tasks"]]);
    unsubscribe();
    unsubscribe();
    await db.insert("notes", { id: "second", title: "Second" });
    expect(notifications).toHaveLength(2);
  });

  test("a throwing subscriber does not fail the write or block other subscribers", async () => {
    const { db } = await testDB();
    db.subscribe(
      on("notes", () => {
        throw new Error("Listener failed");
      }),
    );
    let notifications = 0;
    db.subscribe(
      on("notes", () => {
        notifications++;
      }),
    );
    const loggedError = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      await db.insert("notes", { id: "first", title: "First" });
      expect(loggedError).toHaveBeenCalledTimes(1);
    } finally {
      loggedError.mockRestore();
    }

    expect(notifications).toBe(1);
    expect(await db.query("notes")).toEqual([{ id: "first", title: "First" }]);
  });

  test("concurrent DB writes serialize with distinct mutation IDs", async () => {
    const { name, db } = await testDB();
    await Promise.all([
      db.insert("notes", { id: "a", title: "A" }),
      db.insert("notes", { id: "b", title: "B" }),
    ]);
    expect(
      (await db["~sync"].readPendingTransactions(0, 10)).map(({ mutationID }) => mutationID),
    ).toEqual([1, 2]);
    const reopened = await reopenDB(name);
    expect(await reopened.query("notes")).toEqual([
      { id: "a", title: "A" },
      { id: "b", title: "B" },
    ]);
  });

  test("caught queued failures still abort a transaction, and escaped handles reject", async () => {
    const { db } = await testDB();
    await expect(
      db.transaction(async (tx) => {
        await tx.insert("notes", { id: "a", title: "A" });
        await tx.update("notes", "missing", { title: "Invalid" }).catch(() => {});
      }),
    ).rejects.toThrow("Record does not exist");
    expect(await db.query("notes")).toEqual([]);
    const handle = await db.transaction((tx) => tx);
    await expect(handle.insert("notes", { id: "late", title: "Late" })).rejects.toThrow(
      "callback has finished",
    );
  });

  test("invalid local JSON rolls back state and the outbox", async () => {
    const { storage, db } = await testDB();
    for (const input of [{ id: "bad", title: undefined }, { id: "bad", title: NaN }, []]) {
      await expect(db.insert("notes", input as unknown as Note)).rejects.toThrow();
    }
    const stored = inspectStorage(storage);
    expect(await stored.countEntities()).toBe(0);
    expect(await stored.countPending()).toBe(0);
  });

  test("updates that change nothing write nothing, and updates record only changed fields", async () => {
    const { storage, db } = await testDB();
    await db.insert("notes", { id: "a", title: "A" });
    const before = await inspectStorage(storage).dump();
    let notifications = 0;
    db.subscribe(
      on("notes", () => {
        notifications++;
      }),
    );
    await db.update("notes", "a", {});
    await db.update("notes", "a", { title: "A" });
    expect(notifications).toBe(0);
    expect(await inspectStorage(storage).dump()).toEqual(before);
    await expect(db.update("notes", "missing", {})).rejects.toThrow("does not exist");
    await db.update("notes", "a", { title: "A", done: true });
    expect(
      (await db["~sync"].readPendingTransactions(ids.mutationID(1), 10)).map(
        ({ mutations }) => mutations,
      ),
    ).toEqual([[update("a", { done: true })]]);
  });

  test("increments add to number fields, record only nonzero amounts, and refuse anything else", async () => {
    const { db } = await testDB();
    await db.insert("notes", { id: "a", title: "A" });
    await db.increment("notes", "a", { score: 5 });
    await db.increment("notes", "a", { score: -2 });
    expect((await db.get("notes", "a"))?.score).toBe(3);

    await db.increment("notes", "a", { score: 0 });
    await expect(db.increment("notes", "a", { title: 1 } as never)).rejects.toThrow(
      "Invalid notes record: title",
    );
    await expect(db.increment("notes", "a", { id: 1 } as never)).rejects.toThrow(
      "Records cannot change their key",
    );
    await expect(db.increment("notes", "a", { score: Number.NaN })).rejects.toThrow(
      "An increment must be a finite number",
    );
    await expect(db.increment("notes", "missing", { score: 1 })).rejects.toThrow("does not exist");
    expect(
      (await db["~sync"].readPendingTransactions(ids.mutationID(1), 10)).map(
        ({ mutations }) => mutations,
      ),
    ).toEqual([[increment("a", { score: 5 })], [increment("a", { score: -2 })]]);
  });

  test("pending local edits keep the confirmed value until the server acknowledges them", async () => {
    const { storage, db } = await testDB();
    await receive(db["~sync"], create("a", { title: "Remote" }));
    expect(await inspectStorage(storage).getEntity("a")).toEqual({
      value: { title: "Remote" },
      confirmed: false,
    });
    await db.update("notes", "a", { title: "Local" });
    await db.insert("notes", { id: "b", title: "New" });
    expect(await inspectStorage(storage).getEntity("a")).toEqual({
      value: { title: "Local" },
      confirmed: { title: "Remote" },
    });
    expect(await inspectStorage(storage).getEntity("b")).toEqual({
      value: { id: "b", title: "New" },
      confirmed: undefined,
    });
    // A remote edit to another field rebases under the pending local edit.
    await receive(db["~sync"], update("a", { title: "Remote 2", done: true }));
    expect(await db.get("notes", "a")).toEqual({ id: "a", title: "Local", done: true });
    const { cursor } = await db["~sync"].getSyncPosition();
    // The server returns our own transactions by ID; they leave the outbox.
    await db["~sync"].applyPull({
      from: cursor,
      cursor: ids.seq(cursor + 2),
      transactions: [
        { kind: "outbox", mutationID: ids.mutationID(1) },
        { kind: "outbox", mutationID: ids.mutationID(2) },
      ],
    });
    expect(await inspectStorage(storage).getEntity("a")).toEqual({
      value: { title: "Local", done: true },
      confirmed: false,
    });
    expect(await inspectStorage(storage).countPending()).toBe(0);
    expect(await receive(db["~sync"])).toBe(true);
    expect(
      await db["~sync"].applyPull({
        from: cursor,
        cursor: ids.seq(cursor + 1),
        transactions: [{ kind: "mutations", mutations: [remove("a")] }],
      }),
    ).toBe(false);
    expect(await db.get("notes", "a")).toEqual({ id: "a", title: "Local", done: true });
  });
});

describe("collections", () => {
  test("records are inserted under the ID in their key field, which must be a non-empty string", async () => {
    const { db, storage } = await testDB();
    await db.insert("notes", { id: "a", title: "A" });
    expect(await db.get("notes", "a")).toEqual({ id: "a", title: "A" });
    // A key the schema refuses is a schema error; an empty one passes the schema and is refused as a key.
    for (const record of [{ title: "No key" }, { id: 1, title: "Number" }, null]) {
      await expect(db.insert("notes", record as never)).rejects.toThrow(SchemaError);
    }
    await expect(db.insert("notes", { id: "", title: "Empty" })).rejects.toThrow(TypeError);
    // SQLite holds text as UTF-8, which has no lone surrogates.
    await expect(db.insert("notes", { id: "\ud800", title: "Lone" })).rejects.toThrow(
      "well-formed",
    );
    // Inside a transaction, a bad key poisons the whole transaction.
    await expect(
      db.transaction(async (tx) => {
        await tx.insert("notes", { id: "b", title: "Rolled back" });
        await tx.insert("notes", { id: "", title: "Empty" }).catch(() => {});
      }),
    ).rejects.toThrow("Record key must be a non-empty string: notes.id");
    expect((await db.query("notes")).map(({ id }) => id)).toEqual(["a"]);
    expect(await inspectStorage(storage).countPending()).toBe(1);
  });

  test("updates cannot change a record's key", async () => {
    const { db } = await testDB();
    await db.insert("notes", { id: "a", title: "A" });
    await expect(db.update("notes", "a", { id: "b" } as never)).rejects.toThrow(
      "Records cannot change their key: notes.id",
    );
    await expect(
      db.transaction(async (tx) => {
        await tx.update("notes", "a", { title: "Rolled back" });
        await tx.update("notes", "a", { id: "a" } as never).catch(() => {});
      }),
    ).rejects.toThrow("Records cannot change their key");
    expect(await db.get("notes", "a")).toEqual({ id: "a", title: "A" });
  });

  test("state reads pulled changes", async () => {
    const { db } = await testDB();
    await receive(
      db["~sync"],
      create("kept", { title: "Kept" }),
      create("gone", { title: "Gone" }),
      remove("gone"),
      remove("never-seen"),
    );
    expect(await db.state("notes", "kept")).toEqual({
      kind: "live",
      record: { id: "kept", title: "Kept" },
    });
    expect(await db.state("notes", "gone")).toEqual({ kind: "deleted" });
    expect(await db.state("notes", "never-seen")).toEqual({ kind: "deleted" });
  });

  test("reads take the key from the entity ID, whatever the synced record holds", async () => {
    const { db } = await testDB();
    await receive(
      db["~sync"],
      create("missing", { title: "Missing", done: true }),
      create("other", { id: "wrong", title: "Wrong", done: true }),
    );
    expect(await db.get("notes", "missing")).toEqual({
      id: "missing",
      title: "Missing",
      done: true,
    });
    expect((await db.query("notes")).map(({ id }) => id)).toEqual(["missing", "other"]);
    // Filters and sorts see the same records reads do.
    expect(await db.query("notes", { where: { id: "other" } })).toEqual([
      { id: "other", title: "Wrong", done: true },
    ]);
    expect(await db.query("notes", { where: { id: "wrong" } })).toEqual([]);
    expect(
      (
        await db.query("notes", {
          where: { done: true },
          orderBy: { field: "id", direction: "desc" },
        })
      ).map(({ id }) => id),
    ).toEqual(["other", "missing"]);
  });

  test("schemas reject reserved names and definitions not made by collection()", async () => {
    const storage = await openStorage();
    const notes = collection({ schema: noteSchema, key: "id" });
    // @ts-expect-error Names beginning with ~ belong to the database.
    expect(() => createDB({ storage, collections: { "~meta": notes } })).toThrow(
      "Collection names beginning with ~ are reserved: ~meta",
    );
    // Operation names are ordinary collection names.
    expect(() => createDB({ storage, collections: { transaction: notes } })).not.toThrow();
    expect(() => createDB({ storage, collections: { notes: { key: "id" } as never } })).toThrow(
      "Collection must be declared with collection(): notes",
    );
    expect(() => createDB({ storage, collections: [] as never })).toThrow(
      "Collections must be definitions keyed by name",
    );
    expect(() => collection({ schema: {} as never, key: "id" })).toThrow(
      "Collection schema must come from s",
    );
    expect(() => collection({ schema: noteSchema, key: "" as never })).toThrow(
      "Collection key must name a field",
    );
    await storage.close();
  });

  test("reads and writes reject undeclared collections, and such a write fails its transaction", async () => {
    const { db } = await testDB();
    const untyped = db as unknown as DB;
    await expect(untyped.insert("missing", { id: "a" })).rejects.toThrow(
      "Unknown collection: missing",
    );
    await expect(untyped.get("missing", "a")).rejects.toThrow("Unknown collection: missing");
    await expect(
      untyped.transaction(async (tx) => {
        await tx.insert("notes", { id: "a", title: "Rolled back" });
        await tx.delete("missing", "a").catch(() => {});
      }),
    ).rejects.toThrow("Unknown collection: missing");
    expect(await db.get("notes", "a")).toBeUndefined();
  });

  test("read runs reads across collections on one snapshot", async () => {
    const { db } = await testDB();
    await db.transaction(async (tx) => {
      await tx.insert("notes", { id: "a", title: "A" });
      await tx.insert("tasks", { id: "t", title: "T" });
    });
    let notifications = 0;
    db.subscribe(() => {
      notifications++;
    });

    const both = db.read(async (tx) => ({
      note: await tx.get("notes", "a"),
      tasks: await tx.query("tasks"),
    }));
    // A write that starts while the read runs does not show up in it.
    const write = db.update("notes", "a", { title: "Changed" });
    expect(await both).toEqual({ note: { id: "a", title: "A" }, tasks: [{ id: "t", title: "T" }] });
    await write;
    expect(await db.read((tx) => tx.get("notes", "a"))).toEqual({ id: "a", title: "Changed" });

    // Reads are concurrent within the snapshot, announce nothing and have no write methods.
    expect(
      await db.read((tx) => Promise.all([tx.get("notes", "a"), tx.get("tasks", "missing")])),
    ).toEqual([{ id: "a", title: "Changed" }, undefined]);
    expect(notifications).toBe(1);
    await expect(
      db.read((tx) =>
        (tx as unknown as { insert(collection: string, record: Note): Promise<void> }).insert(
          "notes",
          { id: "b", title: "B" },
        ),
      ),
    ).rejects.toThrow(TypeError);
    await expect(
      db.read(() => {
        throw new Error("Read failed");
      }),
    ).rejects.toThrow("Read failed");
    await db.close();
    await expect(db.read((tx) => tx.get("notes", "a"))).rejects.toThrow("Database is closed");
  });

  test("handles are typed by the schema", async () => {
    const { db } = await testDB();
    const typeChecks = () => {
      // @ts-expect-error The key must name a string field.
      collection({ schema: noteSchema, key: "done" });
      // @ts-expect-error The key must name a field of the record.
      collection({ schema: noteSchema, key: "missing" });
      // @ts-expect-error Records need their key.
      void db.insert("notes", { title: "No key" });
      // @ts-expect-error Patches cannot hold the key.
      void db.update("notes", "a", { id: "b" });
      // @ts-expect-error Only declared collections can be named.
      void db.get("missing", "a");
      // @ts-expect-error Only number fields can be incremented.
      void db.increment("notes", "a", { title: 1 });
      // @ts-expect-error Not even a number field's absent neighbours.
      void db.increment("notes", "a", { missing: 1 });
      // @ts-expect-error Amounts are numbers.
      void db.increment("notes", "a", { score: "1" });
      void db.increment("notes", "a", { score: 1 });
      void db.read(async (tx) => {
        // @ts-expect-error Reads cannot write.
        await tx.insert("notes", { id: "a", title: "A" });
        const task: Task | undefined = await tx.get("tasks", "a");
        return task;
      });
      void db.transaction(async (tx) => {
        // @ts-expect-error Records in a transaction need their key too.
        await tx.insert("tasks", { title: "No key" });
        // @ts-expect-error Nor in a transaction.
        await tx.increment("notes", "a", { done: 1 });
        const note: Note | undefined = await tx.get("notes", "a");
        return note;
      });
    };
    void typeChecks;
  });
});

describe("schema validation", () => {
  const entries = {
    entries: collection({
      schema: s.union("kind", {
        note: s.object({ id: s.string(), text: s.string(), status: s.null() }),
        task: s.object({
          id: s.string(),
          text: s.string(),
          status: s.enum(["open", "done"]),
          due: s.optional(s.string()),
        }),
      }),
      key: "id",
    }),
  };
  const openEntries = async () => createDB({ storage: await openStorage(), collections: entries });

  test("an insert must fit the schema, or stores nothing", async () => {
    const { db, storage } = await testDB();
    await db.insert("notes", { id: "a", title: "A", tags: ["x"], object: { any: [1] } });
    const before = await inspectStorage(storage).dump();
    const insert = db.insert("notes", { id: "b", title: 1, tags: ["x", 2] } as never);
    await expect(insert).rejects.toThrow(SchemaError);
    await expect(insert).rejects.toThrow(
      "Invalid notes record: title: Expected a string; tags.1: Expected a string",
    );
    await expect(insert).rejects.toMatchObject({
      collection: "notes",
      issues: [
        { message: "Expected a string", path: ["title"] },
        { message: "Expected a string", path: ["tags", 1] },
      ],
    });
    expect(await inspectStorage(storage).dump()).toEqual(before);
    // Inside a transaction, it poisons the whole transaction.
    await expect(
      db.transaction(async (tx) => {
        await tx.insert("notes", { id: "c", title: "Rolled back" });
        await tx.insert("notes", { id: "d", title: null } as never).catch(() => {});
      }),
    ).rejects.toThrow(SchemaError);
    expect((await db.query("notes")).map(({ id }) => id)).toEqual(["a"]);
  });

  test("an insert fills its schema's defaults before storing, a patch never does", async () => {
    let nextID = 0;
    const todos = {
      todos: collection({
        schema: s.object({
          id: s.default(s.string(), () => `todo-${++nextID}`),
          title: s.string(),
          done: s.default(s.boolean(), () => false),
          tags: s.default(s.array(s.string()), () => []),
          due: s.optional(s.string()),
        }),
        key: "id",
      }),
    };
    const db = createDB({ storage: await openStorage(), collections: todos });
    // An insert resolves to the record as stored, so a defaulted ID can be used next.
    const inserted = await db.insert("todos", { title: "Default ID" });
    expect(inserted).toEqual({ id: "todo-1", title: "Default ID", done: false, tags: [] });
    // A field passed as undefined is absent, and defaulted like one.
    expect(
      await db.insert("todos", { id: undefined, title: "Undefined ID", due: undefined }),
    ).toEqual({ id: "todo-2", title: "Undefined ID", done: false, tags: [] });
    inserted.tags.push("changed");
    await db.transaction(async (tx) => {
      const named = await tx.insert("todos", { id: "named", title: "Named", done: true });
      await tx.update("todos", named.id, { tags: ["x"] });
    });
    expect(await db.query("todos", { orderBy: { field: "title", direction: "asc" } })).toEqual([
      { id: "todo-1", title: "Default ID", done: false, tags: [] },
      { id: "named", title: "Named", done: true, tags: ["x"] },
      { id: "todo-2", title: "Undefined ID", done: false, tags: [] },
    ]);
    // Defaulting is not coercing: a present field must fit.
    await expect(db.insert("todos", { title: "Bad", done: "no" } as never)).rejects.toThrow(
      "Invalid todos record: done: Expected a boolean",
    );
    // A patch leaving a field out leaves it as it is; one setting it to undefined is refused,
    // since it could mean either that or clearing it.
    await db.update("todos", "named", { title: "Renamed" });
    const unset = "Invalid todos record: due: Expected a value; leave the field out to keep it";
    await expect(db.update("todos", "named", { due: undefined })).rejects.toThrow(unset);
    await expect(
      db.transaction((tx) => tx.update("todos", "named", { due: undefined })),
    ).rejects.toThrow(unset);
    expect(await db.get("todos", "named")).toMatchObject({ done: true, tags: ["x"] });
    // The caller's record is not changed by filling.
    const input = { title: "Untouched" };
    await db.insert("todos", input);
    expect(input).toEqual({ title: "Untouched" });
    await db.close();
  });

  test("an insert leaves out fields set to undefined at any depth, and refuses what JSON cannot hold", async () => {
    let missing: string | undefined;
    const db = createDB({
      storage: await openStorage(),
      collections: {
        notes: collection({
          schema: s.object({
            id: s.string(),
            meta: s.object({ note: s.optional(s.string()) }),
            ref: s.default(s.string(), () => missing as string),
            items: s.optional(s.array(s.object({ id: s.default(s.string(), () => "i") }))),
          }),
          key: "id",
        }),
      },
    });
    missing = "r";
    expect(await db.insert("notes", { id: "a", meta: { note: undefined } })).toEqual({
      id: "a",
      meta: {},
      ref: "r",
    });
    // A defaulted field that create leaves undefined is still required.
    missing = undefined;
    await expect(db.insert("notes", { id: "b", meta: {} })).rejects.toThrow(
      "Invalid notes record: ref: Required",
    );
    // A class instance would lose its prototype in storage, so it is refused, not flattened.
    class Meta {
      note = "n";
    }
    await expect(
      db.insert("notes", { id: "c", meta: new Meta(), ref: "r" } as never),
    ).rejects.toThrow("Invalid notes record: meta: Expected an object");
    // A patch never fills, so defaulted fields within it must be present.
    await expect(db.update("notes", "a", { items: [{}] } as never)).rejects.toThrow(
      "Invalid notes record: items.0.id: Required",
    );
    await db.close();
  });

  test("a patch names declared fields and leaves a record that fits the schema", async () => {
    const db = await openEntries();
    await db.insert("entries", { id: "a", kind: "note", text: "A", status: null });
    await expect(db.update("entries", "a", { title: "typo" } as never)).rejects.toThrow(
      "Invalid entries record: title: Not a field of the schema",
    );
    // Field by field the patch is fine; the record it makes is not.
    await expect(db.update("entries", "a", { kind: "task" })).rejects.toThrow(
      "Invalid entries record: status: Expected one of open, done",
    );
    await db.update("entries", "a", { kind: "task", status: "open" });
    expect(await db.get("entries", "a")).toEqual({
      id: "a",
      kind: "task",
      text: "A",
      status: "open",
    });
    await db.close();
  });

  test("pulled changes are applied unchecked, and a record carrying undeclared fields still updates", async () => {
    const { db } = await testDB();
    // Another device, perhaps on a newer app version, wrote shapes this schema does not know.
    await receive(
      db["~sync"],
      create("a", { id: "a", title: "A", priority: "high" }),
      create("b", { id: "b", title: 7 }),
    );
    expect(await db.get("notes", "b")).toEqual({ id: "b", title: 7 });
    await db.update("notes", "a", { done: true });
    expect(await db.get("notes", "a")).toEqual({
      id: "a",
      title: "A",
      priority: "high",
      done: true,
    });
    // A patch naming the undeclared field is refused, even with the value already stored.
    await expect(db.update("notes", "a", { priority: "high" } as never)).rejects.toThrow(
      "Invalid notes record: priority: Not a field of the schema",
    );
  });

  test("a patch is checked in the fields it names, on the record as the app reads it", async () => {
    const db = await openEntries();
    // Records this schema rejects in other fields: a variant from a newer app version, and a
    // damaged value. A patch to them is checked only where it writes, so they stay editable.
    await receive(
      db["~sync"],
      create("idea", { id: "idea", kind: "idea", text: "Newer" }, "entries"),
      create("damaged", { id: "damaged", kind: "task", text: 7, status: "open" }, "entries"),
    );
    await db.transaction(async (tx) => {
      await tx.update("entries", "idea", { text: "Edited" });
      await tx.update("entries", "damaged", { status: "done" });
    });
    expect(await db.get("entries", "damaged")).toMatchObject({ text: 7, status: "done" });
    await expect(db.update("entries", "damaged", { status: "lost" } as never)).rejects.toThrow(
      "Invalid entries record: status: Expected one of open, done",
    );
    // Naming the tag changes the variant, so the whole record must fit it.
    await expect(db.update("entries", "damaged", { kind: "note", status: null })).rejects.toThrow(
      "Invalid entries record: text: Expected a string",
    );
    await expect(db.update("entries", "idea", { kind: "note" })).rejects.toThrow(
      "Invalid entries record: status: Required",
    );
    // A field is checked as the record's variant declares it, or, for a variant this client
    // does not know, as some variant does.
    await db.insert("entries", { id: "note", kind: "note", text: "", status: null });
    await expect(db.update("entries", "note", { due: "today" } as never)).rejects.toThrow(
      "Invalid entries record: due: Not a field of kind note",
    );
    await expect(db.update("entries", "idea", { text: 42 } as never)).rejects.toThrow(
      "Invalid entries record: text: Expected a string",
    );
    await db.update("entries", "idea", { due: "today" } as never);
    await expect(db.update("entries", "note", { constructor: "x" } as never)).rejects.toThrow(
      "Invalid entries record: constructor: Not a field of the schema",
    );
    await db.close();
  });
});

describe("storage compatibility", () => {
  test(`selective pages continue from their cursors`, async () => {
    const { db } = await testDB();
    await db.transaction(async (tx) => {
      for (let i = 0; i < 150; i++)
        await tx.insert("notes", {
          id: String(i).padStart(3, "0"),
          title: "large".repeat(1000),
          done: [2, 129, 149].includes(i),
        });
    });
    const options = { limit: 1, where: { done: true } };
    const first = await db.queryPage("notes", options);
    expect(first.data).toHaveLength(1);
    expect(first.cursor?.after).toBe("002");
    const second = await db.queryPage("notes", { ...options, cursor: first.cursor });
    expect(second.cursor?.after).toBe("129");
    const third = await db.queryPage("notes", { ...options, cursor: second.cursor });
    expect(third.data).toHaveLength(1);
    expect(third.cursor).toBeNull();
  });

  test(`DB captures local values and closing drains accepted calls`, async () => {
    const { db } = await testDB();
    const document = { title: "Captured", object: { nested: [1, 2] } };
    const inserting = db.insert("notes", { ...document, id: "a" });
    document.title = "Mutated";
    document.object.nested[0] = 99;
    const reading = db.query("notes");
    const closing = db.close();
    await expect(db.query("notes")).rejects.toThrow("closed");
    await expect(db.get("notes", "a")).rejects.toThrow("closed");
    await inserting;
    expect(await reading).toEqual([{ id: "a", title: "Captured", object: { nested: [1, 2] } }]);
    await closing;
    await db.close();
  });

  test(`wide records and large pulls apply whole`, async () => {
    const { db } = await testDB();
    const fields = {
      title: "Wide",
      ...Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`field-${i}`, i])),
    };
    await receive(
      db["~sync"],
      create("wide", fields),
      ...Array.from({ length: 300 }, (_, i) => create(`other-${i}`, { title: "Other" })),
    );
    expect(await db.get("notes", "wide")).toEqual({ ...fields, id: "wide" });
    expect(await db.query("notes")).toHaveLength(301);
  });

  test("reopening preserves state, pending mutations, cursor and device identity", async () => {
    const { name, db, storage } = await testDB();
    await db.insert("notes", { id: "a", title: "Saved" });
    await receive(db["~sync"], create("remote", { title: "Remote" }));
    const before = await inspectStorage(storage).getMeta();
    await db.close();
    const reopened = await reopenDB(name);
    expect(await reopened["~sync"].getSyncPosition()).toEqual({
      spaceID: null,
      deviceID: before.deviceID,
      cursor: 1,
      epoch: 1,
    });
    expect(await reopened.query("notes")).toEqual([
      { id: "a", title: "Saved" },
      { id: "remote", title: "Remote" },
    ]);
    await reopened.update("notes", "a", { title: "After restart" });
    expect(
      (await reopened["~sync"].readPendingTransactions(0, 10)).map(({ mutationID }) => mutationID),
    ).toEqual([1, 2]);
  });

  test("separate DB handles share atomic mutation IDs", async () => {
    const { name, db } = await testDB();
    const second = await reopenDB(name);
    await Promise.all([
      db.insert("notes", { id: "a", title: "First" }),
      second.insert("notes", { id: "b", title: "Second" }),
    ]);
    expect(
      (await db["~sync"].readPendingTransactions(0, 10)).map(({ mutationID }) => mutationID),
    ).toEqual([1, 2]);
  });
});

describe("storage initialization", () => {
  test(`storage that holds data but no sync metadata rejects without changing it`, async () => {
    const { db, storage } = await testDB();
    await db.insert("notes", { id: "a", title: "Saved" });
    await storage.exec("DELETE FROM meta");
    const all = inspectStorage(storage).dump;
    const before = await all();
    const unrecognized = openTestDB(storage);
    try {
      await expect(unrecognized.query("notes")).rejects.toThrow(
        "Expected empty storage for a new database",
      );
      expect(await all()).toEqual(before);
    } finally {
      await unrecognized.close();
    }
  });
});

test("invalid epochs are rejected", async () => {
  const storage = await openStorage();
  for (const epoch of [0, 1.5, -1, Number.NaN]) {
    expect(() => openTestDB(storage, { epoch })).toThrow("Epoch");
  }
});

describe("notifications across handles", () => {
  const until = async (condition: () => boolean) => {
    for (let attempt = 0; attempt < 100 && !condition(); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    expect(condition()).toBe(true);
  };

  test("commits through one handle notify subscribers of another, such as another tab", async () => {
    const { name, db } = await testDB();
    const other = await reopenDB(name);
    const seen: string[] = [];
    let own = 0;
    db.subscribe(on("notes", () => own++));
    other.subscribe(on("notes", () => seen.push("notes")));
    other.subscribe(on("tasks", () => seen.push("tasks")));
    await db.insert("notes", { id: "a", title: "A" });
    await until(() => seen.length === 1);
    expect(seen).toEqual(["notes"]);
    // The writing handle notifies its own subscribers once, not again through the channel.
    expect(own).toBe(1);
    expect(await other.get("notes", "a")).toEqual({ id: "a", title: "A" });
    // Pulled changes announce the collections they changed, once per commit.
    await receive(db["~sync"], create("t", { title: "T" }, "tasks"), create("b", { title: "B" }));
    await until(() => seen.length === 3);
    expect(seen.slice(1).sort()).toEqual(["notes", "tasks"]);
    // Commits that change nothing announce nothing.
    await db.transaction(() => {});
    await db.update("notes", "a", { title: "A" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(seen).toHaveLength(3);
  });

  test("closed handles stop listening, and malformed announcements are ignored", async () => {
    const { name, db } = await testDB();
    const other = await reopenDB(name);
    const seen: string[] = [];
    other.subscribe(on("notes", () => seen.push("notes")));
    const stranger = new BroadcastChannel(`db-changes:${name}`);
    try {
      for (const data of [null, "notes", { collections: "notes" }, { collections: [1] }])
        stranger.postMessage(data);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(seen).toEqual([]);
      await other.close();
      await db.insert("notes", { id: "a", title: "A" });
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(seen).toEqual([]);
    } finally {
      stranger.close();
    }
  });

  test("independent databases never notify each other", async () => {
    const { db } = await testDB();
    const { db: other } = await testDB();
    const seen: string[] = [];
    other.subscribe(on("notes", () => seen.push("notes")));
    await db.insert("notes", { id: "a", title: "A" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(seen).toEqual([]);
  });
});
