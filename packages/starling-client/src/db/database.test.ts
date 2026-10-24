import * as ids from "@byearlybird/starling-protocol/test-utils";
import { describe, expect, test as baseTest, test, vi } from "vite-plus/test";
import "fake-indexeddb/auto";
import { SYNC_META_KEY } from "./state";
import {
  testDB as createTestDB,
  backends,
  openStorage,
  openTestDB,
  reopenDB,
  inspectStorage,
  testDB,
  on,
  receive,
  create,
  update,
  remove,
} from "./test-utils";
import type { Note, Task, TestDB } from "./test-utils";
import { collection, createDB, type } from "./database";
import type { DB } from "./database";
import type { QueryBuilder, QueryCursor, QueryFilter } from "./query";
import type { Key, Range, StorageAdapter, StorageReader } from "./storage";

describe("atomic derived state", () => {
  for (const backend of backends) {
    test(`${backend}: metadata write failure rolls back state, outbox and cursor`, async () => {
      const { db, storage } = await testDB(backend);
      await db.insert("notes", { id: "a", title: "Before" });
      const before = await inspectStorage(storage).dump();
      let fail = true;
      const faulty = openTestDB({
        read: (run) => storage.read(run),
        write: (run) =>
          storage.write((tx) =>
            run({
              ...tx,
              putMany(entries) {
                if (fail && entries.some(({ key }) => key[0] === "meta"))
                  throw new Error("Metadata write failed");
                return tx.putMany(entries);
              },
            }),
          ),
        close: () => storage.close(),
      });
      let notifications = 0;
      faulty.subscribe(
        on("notes", () => {
          notifications++;
        }),
      );
      await expect(faulty.delete("notes", "a")).rejects.toThrow("Metadata write failed");
      await expect(receive(faulty["~sync"], remove("a"))).rejects.toThrow("Metadata write failed");
      expect(await inspectStorage(storage).dump()).toEqual(before);
      expect((await faulty.query("notes")).data).toEqual([{ id: "a", title: "Before" }]);
      expect(notifications).toBe(0);
      fail = false;
      await faulty.delete("notes", "a");
      expect((await faulty.query("notes")).data).toEqual([]);
      expect(notifications).toBe(1);
      await faulty.close();
    });
  }
});

describe("transactions", () => {
  for (const backend of backends) {
    const testDB = () => createTestDB(backend);
    const test = (title: string, run: () => Promise<void>) => baseTest(`${backend}: ${title}`, run);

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
      expect((await db.query("notes")).data).toEqual([]);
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
      expect((await db.query("notes")).data).toEqual([{ id: "note-1", title: "First" }]);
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
        expect((await tx.query("notes", { filter: (q) => q.eq("done", true) })).data).toEqual([
          { id: "first", title: "First", done: true },
          { id: "second", title: "Second", done: true },
        ]);
        await tx.delete("notes", "first");
        return (await tx.query("notes")).data;
      });

      expect(matching).toEqual([{ id: "second", title: "Second", done: true }]);
      expect((await db.query("notes")).data).toEqual(matching);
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
      expect((await db.query("notes")).data).toEqual([{ id: "existing", title: "Existing" }]);
      expect(await stored.countEntities()).toBe(1);
      expect((await stored.getMeta()).nextMutationID).toBe(2);
      expect(notifications).toBe(0);

      await expect(
        db.transaction(async (tx) => {
          await tx.update("notes", "existing", { title: "Changed" });
          throw new Error("Cancel batch");
        }),
      ).rejects.toThrow("Cancel batch");
      expect((await db.query("notes")).data).toEqual([{ id: "existing", title: "Existing" }]);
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
        expect((await tx.query("notes")).data).toEqual([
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
        observedNotes = db.query("notes").then(({ data }) => data);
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
      expect((await db.query("notes")).data).toEqual([{ id: "first", title: "First" }]);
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
      const reopened = backend === "memory" ? db : await reopenDB(backend, name);
      expect((await reopened.query("notes")).data).toEqual([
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
      expect((await db.query("notes")).data).toEqual([]);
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
  }
});

describe("collections", () => {
  test("records are inserted under the ID in their key field, which must be a non-empty string", async () => {
    const { db, storage } = await testDB("memory");
    await db.insert("notes", { id: "a", title: "A" });
    expect(await db.get("notes", "a")).toEqual({ id: "a", title: "A" });
    for (const record of [
      { title: "No key" },
      { id: "", title: "Empty" },
      { id: 1, title: "Number" },
      null,
    ]) {
      await expect(db.insert("notes", record as never)).rejects.toThrow(TypeError);
    }
    // Inside a transaction, a missing key poisons the whole transaction.
    await expect(
      db.transaction(async (tx) => {
        await tx.insert("notes", { id: "b", title: "Rolled back" });
        await tx.insert("notes", { title: "No key" } as never).catch(() => {});
      }),
    ).rejects.toThrow("Record key must be a non-empty string: notes.id");
    expect((await db.query("notes")).data.map(({ id }) => id)).toEqual(["a"]);
    expect(await inspectStorage(storage).countPending()).toBe(1);
  });

  test("updates cannot change a record's key", async () => {
    const { db } = await testDB("memory");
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

  test("state reads pulled changes and upgrades live records", async () => {
    const { db } = await testDB("memory", {
      upgrade: { notes: (stored) => ({ done: false, ...stored }) as Note },
    });
    await receive(
      db["~sync"],
      create("kept", { title: "Kept" }),
      create("gone", { title: "Gone" }),
      remove("gone"),
      remove("never-seen"),
    );
    expect(await db.state("notes", "kept")).toEqual({
      kind: "live",
      record: { id: "kept", title: "Kept", done: false },
    });
    expect(await db.state("notes", "gone")).toEqual({ kind: "deleted" });
    expect(await db.state("notes", "never-seen")).toEqual({ kind: "deleted" });
  });

  test("reads take the key from the entity ID, whatever the synced record or upgrade holds", async () => {
    const { db } = await testDB("memory", {
      indexes: { notes: ["id", ["done", "id"]] },
      upgrade: { notes: (stored) => ({ ...stored, id: "from upgrade" }) as Note },
    });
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
    expect((await db.query("notes")).data.map(({ id }) => id)).toEqual(["missing", "other"]);
    // Indexes see the same records reads do.
    expect((await db.query("notes", { filter: (q) => q.eq("id", "other") })).data).toEqual([
      { id: "other", title: "Wrong", done: true },
    ]);
    expect((await db.query("notes", { filter: (q) => q.eq("id", "wrong") })).data).toEqual([]);
    expect(
      (
        await db.query("notes", {
          filter: (q) => q.eq("done", true),
          orderBy: { field: "id", direction: "desc" },
        })
      ).data.map(({ id }) => id),
    ).toEqual(["other", "missing"]);
  });

  test("schemas reject reserved names and definitions not made by collection()", async () => {
    const storage = await openStorage("memory", "");
    const notes = collection({ schema: type<Note>(), key: "id" });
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
      "Collection schema must come from type()",
    );
    expect(() => collection({ schema: type<Note>(), key: "" as never })).toThrow(
      "Collection key must name a field",
    );
    expect(() => collection({ schema: type<Note>(), key: "id", upgrade: "no" as never })).toThrow(
      "Upgrade must be a function",
    );
    await storage.close();
  });

  test("reads and writes reject undeclared collections, and such a write fails its transaction", async () => {
    const { db } = await testDB("memory");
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
    const { db } = await testDB("memory");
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
      tasks: (await tx.query("tasks")).data,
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
    const { db } = await testDB("memory");
    const typeChecks = () => {
      // @ts-expect-error The key must name a string field.
      collection({ schema: type<Note>(), key: "done" });
      // @ts-expect-error The key must name a field of the record.
      collection({ schema: type<Note>(), key: "missing" });
      // @ts-expect-error Records need their key.
      void db.insert("notes", { title: "No key" });
      // @ts-expect-error Patches cannot hold the key.
      void db.update("notes", "a", { id: "b" });
      // @ts-expect-error Only declared collections can be named.
      void db.get("missing", "a");
      void db.read(async (tx) => {
        // @ts-expect-error Reads cannot write.
        await tx.insert("notes", { id: "a", title: "A" });
        const task: Task | undefined = await tx.get("tasks", "a");
        return task;
      });
      void db.transaction(async (tx) => {
        // @ts-expect-error Records in a transaction need their key too.
        await tx.insert("tasks", { title: "No key" });
        const note: Note | undefined = await tx.get("notes", "a");
        return note;
      });
    };
    void typeChecks;
    expect(Object.keys(db).sort()).toEqual([
      "close",
      "delete",
      "get",
      "insert",
      "query",
      "read",
      "state",
      "subscribe",
      "transaction",
      "update",
      "watch",
      "~sync",
    ]);
  });
});

describe("storage compatibility", () => {
  for (const backend of backends) {
    test(`${backend}: bounded selective reads resume inside prefetched entity batches`, async () => {
      const { db, storage } = await testDB(backend);
      await db.transaction(async (tx) => {
        for (let i = 0; i < 150; i++)
          await tx.insert("notes", {
            id: String(i).padStart(3, "0"),
            title: "large".repeat(1000),
            done: [2, 129, 149].includes(i),
          });
      });
      const reads: Key[] = [];
      const scans: { range: Range; limit: number }[] = [];
      const wrap = (tx: StorageReader): StorageReader => ({
        get(key) {
          reads.push(key);
          return tx.get(key);
        },
        getMany(keys) {
          reads.push(...keys);
          return tx.getMany(keys);
        },
        scan(range, options) {
          scans.push({ range, limit: options.limit });
          return tx.scan(range, options);
        },
      });
      const traced: StorageAdapter = {
        read: (run) => storage.read((tx) => run(wrap(tx))),
        write: (run) => storage.write(run),
        close: () => storage.close(),
      };
      const reader = openTestDB(traced);
      const options = {
        limit: 1,
        fields: ["title"] as const,
        filter: (q: QueryBuilder<Note>) => q.eq("done", true),
      };
      const first = await reader.query("notes", options);
      expect(first.data).toHaveLength(1);
      expect(first.cursor?.after).toBe("002");
      // Live documents arrive with the scan: no per-entity reads.
      expect(reads).toEqual([]);
      const second = await reader.query("notes", { ...options, cursor: first.cursor });
      expect(second.cursor?.after).toBe("129");
      const third = await reader.query("notes", { ...options, cursor: second.cursor });
      expect(third.data).toHaveLength(1);
      expect(third.cursor).toBeNull();
      expect(scans.every(({ limit }) => limit <= 128)).toBe(true);
    });

    test(`${backend}: DB captures local values and closing drains accepted calls`, async () => {
      const { db } = await testDB(backend);
      const document = { title: "Captured", object: { nested: [1, 2] } };
      const inserting = db.insert("notes", { ...document, id: "a" });
      document.title = "Mutated";
      document.object.nested[0] = 99;
      const reading = db.query("notes").then(({ data }) => data);
      const closing = db.close();
      await expect(db.query("notes")).rejects.toThrow("closed");
      await expect(db.get("notes", "a")).rejects.toThrow("closed");
      await inserting;
      expect(await reading).toEqual([{ id: "a", title: "Captured", object: { nested: [1, 2] } }]);
      await closing;
      await db.close();
    });

    test(`${backend}: wide records and large pulls cross storage page boundaries`, async () => {
      const { db } = await testDB(backend);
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
      expect((await db.query("notes")).data).toHaveLength(301);
    });
  }

  test("reopening preserves state, pending mutations, cursor and device identity", async () => {
    const { name, db, storage } = await testDB("indexeddb");
    await db.insert("notes", { id: "a", title: "Saved" });
    await receive(db["~sync"], create("remote", { title: "Remote" }));
    const before = await inspectStorage(storage).getMeta();
    await db.close();
    const reopened = await reopenDB("indexeddb", name);
    expect(await reopened["~sync"].getSyncPosition()).toEqual({
      spaceID: null,
      deviceID: before.deviceID,
      cursor: 1,
      epoch: 1,
    });
    expect((await reopened.query("notes")).data).toEqual([
      { id: "a", title: "Saved" },
      { id: "remote", title: "Remote" },
    ]);
    await reopened.update("notes", "a", { title: "After restart" });
    expect(
      (await reopened["~sync"].readPendingTransactions(0, 10)).map(({ mutationID }) => mutationID),
    ).toEqual([1, 2]);
  });

  test("separate DB handles share atomic mutation IDs", async () => {
    const { name, db } = await testDB("indexeddb");
    const second = await reopenDB("indexeddb", name);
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
  for (const backend of backends) {
    test(`${backend}: storage that holds data but no sync metadata rejects without changing it`, async () => {
      const { db, storage } = await testDB(backend);
      await db.insert("notes", { id: "a", title: "Saved" });
      await storage.write((tx) => tx.removeMany([SYNC_META_KEY]));
      const all = () => storage.read((tx) => tx.scan({ prefix: [] }, { limit: 1000 }));
      const before = await all();
      const unrecognized = openTestDB({
        read: (run) => storage.read(run),
        write: (run) => storage.write(run),
        async close() {},
      });
      try {
        await expect(unrecognized.query("notes")).rejects.toThrow(
          "Expected empty storage for a new database",
        );
        expect(await all()).toEqual(before);
      } finally {
        await unrecognized.close();
      }
    });
  }
});

describe("schema upgrades", () => {
  // Version 2 of the app replaced the `status` string with a `done` flag.
  const upgrade = {
    notes: (stored: Record<string, unknown>) =>
      ({ ...stored, done: stored.done ?? stored.status === "done" }) as Note,
  };

  test("reads return upgraded records while storage keeps what was written", async () => {
    const { db, storage } = await testDB("memory");
    await db.insert("notes", { id: "a", title: "A", status: "done" });
    await db.insert("notes", { id: "b", title: "B", status: "open" });
    await db.insert("notes", { id: "c", title: "C", done: false, status: "done" });
    await db.insert("tasks", { id: "t", title: "T" });
    const upgraded = openTestDB(
      {
        read: (run) => storage.read(run),
        write: (run) => storage.write(run),
        async close() {},
      },
      { upgrade },
    );
    try {
      expect(await upgraded.get("notes", "a")).toEqual({
        id: "a",
        title: "A",
        status: "done",
        done: true,
      });
      // Fields written in the new shape take precedence, so the upgrade is idempotent.
      expect(await upgraded.get("notes", "c")).toEqual({
        id: "c",
        title: "C",
        status: "done",
        done: false,
      });
      // Filters and projections see the upgraded record.
      expect((await upgraded.query("notes", { filter: (q) => q.eq("done", true) })).data).toEqual([
        { id: "a", title: "A", status: "done", done: true },
      ]);
      expect((await upgraded.query("notes", { limit: 10, fields: ["done"] })).data).toEqual([
        { done: true },
        { done: false },
        { done: false },
      ]);
      expect(await upgraded.transaction((tx) => tx.get("notes", "b"))).toEqual({
        id: "b",
        title: "B",
        status: "open",
        done: false,
      });
      // Collections without an upgrade read unchanged.
      expect(await upgraded.get("tasks", "t")).toEqual({ id: "t", title: "T" });
      expect((await inspectStorage(storage).getEntity("a")).value).toEqual({
        id: "a",
        title: "A",
        status: "done",
      });
      // An update writes only fields that differ from storage, including ones the upgrade derived.
      await upgraded.update("notes", "b", { done: false });
      expect((await upgraded["~sync"].readPendingTransactions(0, 10)).at(-1)!.mutations).toEqual([
        { kind: "update", collection: "notes", entityID: "b", value: { done: false } },
      ]);
    } finally {
      await upgraded.close();
    }
  });

  test("invalid options and upgrade results are rejected", async () => {
    const storage = {
      read: () => Promise.reject(),
      write: () => Promise.reject(),
      async close() {},
    } as unknown as StorageAdapter;
    for (const epoch of [0, 1.5, -1, Number.NaN]) {
      expect(() => openTestDB(storage, { epoch })).toThrow("Epoch");
    }
    expect(() => openTestDB(storage, { upgrade: { notes: "not a function" } as never })).toThrow(
      "Upgrade must be a function",
    );
    const { db } = await testDB("memory", { upgrade: { notes: () => null as never } });
    await db.insert("notes", { id: "a", title: "A" });
    await expect(db.get("notes", "a")).rejects.toThrow("Upgrade must return a record");
  });
});

describe("notifications across handles", () => {
  const until = async (condition: () => boolean) => {
    for (let attempt = 0; attempt < 100 && !condition(); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    expect(condition()).toBe(true);
  };

  test("commits through one handle notify subscribers of another, such as another tab", async () => {
    const { name, db } = await testDB("indexeddb");
    const other = await reopenDB("indexeddb", name);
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
    const { name, db } = await testDB("indexeddb");
    const other = await reopenDB("indexeddb", name);
    const seen: string[] = [];
    other.subscribe(on("notes", () => seen.push("notes")));
    const stranger = new BroadcastChannel(`db-changes:indexeddb:${name}`);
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

  test("independent memory databases never notify each other", async () => {
    const { db } = await testDB("memory");
    const { db: other } = await testDB("memory");
    const seen: string[] = [];
    other.subscribe(on("notes", () => seen.push("notes")));
    await db.insert("notes", { id: "a", title: "A" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(seen).toEqual([]);
  });
});

describe("indexes", () => {
  const declared = { notes: ["done", "status", ["status", "done"], "score"] } as const;
  const filters: QueryFilter<Note>[] = [
    (q) => q.eq("done", true),
    (q) => q.eq("done", false),
    (q) => q.eq("status", null),
    (q) => q.eq("status", "x"),
    (q) => q.and(q.eq("status", "x"), q.eq("done", true)),
    (q) => q.eq("score", 1.5),
    (q) => q.eq("score", 0),
    (q) => q.and(q.eq("done", true), q.gt("score", 0)),
    (q) => q.or(q.eq("done", true), q.eq("status", "x")),
  ];
  const insertNotes = (db: TestDB, count: number) =>
    db.transaction(async (tx) => {
      for (let i = 0; i < count; i++)
        await tx.insert("notes", {
          id: `n${String(i).padStart(2, "0")}`,
          title: `${i}`,
          done: i % 5 === 0,
        });
    });

  for (const backend of backends) {
    test(`indexed queries return what a scan returns through local writes, pulls and rebases (${backend})`, async () => {
      const { db: indexed } = await testDB(backend, { indexes: declared });
      const { db: plain } = await testDB(backend);
      let seed = 7;
      const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
      const values = (): Omit<Note, "id"> => ({
        title: `t${random(3)}`,
        ...(random(3) ? { done: random(2) === 0 } : {}),
        ...(random(3) ? { status: [null, "x", "y"][random(3)]! } : {}),
        ...(random(2) ? { score: [0, -0, 1.5, 2][random(4)]! } : {}),
      });
      const deleted = new Set<string>();
      for (let step = 0; step < 200; step++) {
        const id = `n${random(15)}`;
        const existing = await plain.get("notes", id);
        const kind = random(6);
        const value = values();
        const remote = kind === 3 ? create(id, value) : kind === 4 ? update(id, value) : remove(id);
        if (kind === 2 || kind === 5) deleted.add(id);
        for (const db of [indexed, plain]) {
          if (kind === 0 && existing === undefined && !deleted.has(id))
            await db.insert("notes", { ...value, id });
          else if (kind === 1 && existing) await db.update("notes", id, value);
          else if (kind === 2) await db.delete("notes", id);
          else if (kind >= 3) await receive(db["~sync"], remote);
        }
        if (step % 20 === 19) {
          for (const filter of filters)
            expect((await indexed.query("notes", { filter: filter })).data).toEqual(
              (await plain.query("notes", { filter: filter })).data,
            );
        }
      }
    });
  }

  test("ordered queries read the same pages from an index as from a sort, across directions, bounds and limits", async () => {
    const orderIndexes = {
      notes: [["status", "score"], ["score"], ["done", "status"], ["done", "title"]],
    } as const;
    const { db: indexed } = await testDB("memory", { indexes: orderIndexes });
    const { db: plain } = await testDB("memory");
    let seed = 11;
    const ids: string[] = [];
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 120; i++) {
      const value: Omit<Note, "id"> = {
        title: `t${random(5)}`,
        ...(random(4) ? { done: random(2) === 0 } : {}),
        ...(random(4) ? { status: [null, "x", "y", "X"][random(4)]! } : {}),
        ...(random(4) ? { score: [0, 1.5, 2, -3, 2][random(5)]! } : {}),
      };
      const id = `n${random(1000)}-${i}`;
      ids.push(id);
      for (const db of [indexed, plain]) await db.insert("notes", { ...value, id });
      // Some records change after their index entries were written.
      if (i % 7 === 0)
        for (const db of [indexed, plain]) await db.update("notes", id, { score: 2, status: "y" });
    }
    for (const db of [indexed, plain]) {
      // Pulled changes keep entries current too.
      expect(await receive(db["~sync"], update(ids[0]!, { score: 9 }), remove(ids[1]!))).toBe(true);
    }
    type Ordered = {
      filter?: QueryFilter<Note>;
      orderBy: { field: "score" | "status" | "title"; direction?: "asc" | "desc" };
    };
    const cases: Ordered[] = [
      { orderBy: { field: "score" } },
      { filter: (q) => q.eq("status", "x"), orderBy: { field: "score", direction: "desc" } },
      { filter: (q) => q.and(q.eq("status", "y"), q.gt("score", 0)), orderBy: { field: "score" } },
      {
        filter: (q) => q.and(q.gte("score", 0), q.lt("score", 2)),
        orderBy: { field: "score", direction: "desc" },
      },
      {
        filter: (q) => q.and(q.gt("score", -5), q.lte("score", 2), q.ne("title", "t1")),
        orderBy: { field: "score" },
      },
      { filter: (q) => q.eq("score", 2), orderBy: { field: "score", direction: "desc" } },
      {
        filter: (q) => q.and(q.eq("done", true), q.gt("title", "t1")),
        orderBy: { field: "title" },
      },
      { filter: (q) => q.eq("done", false), orderBy: { field: "status", direction: "desc" } },
      { filter: (q) => q.or(q.eq("status", "x"), q.eq("done", true)), orderBy: { field: "score" } },
      { orderBy: { field: "title", direction: "desc" } },
    ];
    for (const options of cases) {
      const expected = (await plain.query("notes", options)).data;
      expect((await indexed.query("notes", options)).data).toEqual(expected);
      for (const limit of [1, 3, 50]) {
        for (const db of [indexed, plain]) {
          const seen: Note[] = [];
          let cursor: QueryCursor | null = null;
          do {
            const page: { data: Note[]; cursor: QueryCursor | null } = await db.query("notes", {
              ...options,
              limit,
              cursor,
            });
            seen.push(...page.data);
            cursor = page.cursor;
          } while (cursor);
          expect(seen).toEqual(expected);
        }
      }
    }
  });

  test("an index serving an order reads only the records a page needs", async () => {
    const storage = await openStorage("memory", "");
    let fetched = 0;
    const counting = {
      ...storage,
      read: <T>(run: (tx: StorageReader) => T | Promise<T>) =>
        storage.read((tx) =>
          run({
            ...tx,
            getMany: (keys) => {
              fetched += keys.filter((key) => key[0] === "live").length;
              return tx.getMany(keys);
            },
          }),
        ),
    } as StorageAdapter;
    const db = openTestDB(counting, { indexes: { notes: ["score"] } });
    try {
      await db.transaction(async (tx) => {
        for (let i = 0; i < 200; i++)
          await tx.insert("notes", { id: `n${i}`, title: `${i}`, score: i % 50 });
      });
      const page = await db.query("notes", {
        orderBy: { field: "score", direction: "desc" },
        limit: 3,
      });
      // Ties run by ID in the same direction: as strings, "n99" > "n49" > "n199".
      expect(page.data.map(({ title }) => title)).toEqual(["99", "49", "199"]);
      // Three results and one record to learn that more follow.
      expect(fetched).toBe(4);
    } finally {
      await db.close();
    }
  });

  test("an index returns the same pages as a scan, continuing in ID order", async () => {
    const { db } = await testDB("memory", { indexes: { notes: ["done"] } });
    const { db: plain } = await testDB("memory");
    await insertNotes(db, 20);
    await insertNotes(plain, 20);
    const titles = (page: { data: Note[] }) => page.data.map(({ title }) => title);
    const indexedPage = await db.query("notes", { filter: (q) => q.eq("done", true), limit: 10 });
    expect([titles(indexedPage), indexedPage.cursor]).toEqual([["0", "5", "10", "15"], null]);
    const scannedPage = await plain.query("notes", {
      filter: (q) => q.eq("done", true),
      limit: 10,
    });
    expect([titles(scannedPage), scannedPage.cursor]).toEqual([["0", "5", "10", "15"], null]);
    const seen: string[] = [];
    let cursor: QueryCursor | null | undefined;
    do {
      const page = await db.query("notes", { filter: (q) => q.eq("done", true), limit: 1, cursor });
      seen.push(...titles(page));
      cursor = page.cursor;
    } while (cursor);
    expect(seen).toEqual(["0", "5", "10", "15"]);
    // Transactions see their own writes through the index.
    expect(
      await db.transaction(async (tx) => {
        await tx.update("notes", "n01", { done: true });
        await tx.delete("notes", "n05");
        return (await tx.query("notes", { filter: (q) => q.eq("done", true) })).data.map(
          ({ title }) => title,
        );
      }),
    ).toEqual(["0", "1", "10", "15"]);
  });

  test("opening builds indexes for existing records, and rebuilds them when definitions or upgrades change", async () => {
    const { db, name } = await testDB("indexeddb");
    await db.insert("notes", { id: "a", title: "A", status: "done" });
    await db.insert("notes", { id: "b", title: "B", done: true });
    await db.insert("notes", { id: "c", title: "C", done: false });
    await db.close();
    const indexes = { notes: ["done"] } as const;
    const indexed = await reopenDB("indexeddb", name, { indexes });
    expect(await indexed.query("notes", { filter: (q) => q.eq("done", true), limit: 10 })).toEqual({
      data: [{ id: "b", title: "B", done: true }],
      cursor: null,
    });
    await indexed.close();
    // The upgrade changes indexed values, so this version rebuilds the entries.
    const upgrade = {
      notes: (stored: Record<string, unknown>) =>
        ({ ...stored, done: stored.done ?? stored.status === "done" }) as Note,
    };
    const upgraded = await reopenDB("indexeddb", name, { indexes, upgrade });
    expect(
      (await upgraded.query("notes", { filter: (q) => q.eq("done", true), limit: 10 })).data.map(
        ({ title }) => title,
      ),
    ).toEqual(["A", "B"]);
    await upgraded.close();
    // Dropping every declaration removes every entry.
    const storage = await openStorage("indexeddb", name);
    const unindexed = openTestDB(storage);
    expect(
      (await unindexed.query("notes", { filter: (q) => q.eq("done", true) })).data,
    ).toHaveLength(1);
    expect(
      (await inspectStorage(storage).dump()).filter(
        ({ key }) => key[0] === "index" || key[1] === "indexes",
      ),
    ).toEqual([]);
    await unindexed.close();
  });

  test("handles open with different definitions stay correct, rebuilding before each write", async () => {
    const { db: current, name } = await testDB("indexeddb", { indexes: { notes: ["done"] } });
    const earlier = await reopenDB("indexeddb", name);
    const done = async () =>
      (await current.query("notes", { filter: (q) => q.eq("done", true) })).data.map(
        ({ title }) => title,
      );
    await earlier.insert("notes", { id: "x", title: "X", done: true });
    // The other handle dropped the entries, so this one scans until its next write.
    expect(await done()).toEqual(["X"]);
    await current.insert("notes", { id: "y", title: "Y", done: true });
    expect(await done()).toEqual(["X", "Y"]);
    await earlier.update("notes", "x", { done: false });
    expect(await done()).toEqual(["Y"]);
    await current.update("notes", "y", { done: false });
    expect(await done()).toEqual([]);
  });

  test("a record whose upgrade fails is left out of indexes without blocking writes or pulls", async () => {
    const { db } = await testDB("memory", {
      indexes: { notes: ["done"] },
      upgrade: {
        notes: (stored) => {
          if (stored.title === "bad") throw new Error("broken");
          return stored as Note;
        },
      },
    });
    await db.insert("notes", { id: "a", title: "bad", done: true });
    expect(await receive(db["~sync"], create("b", { title: "bad", done: true }))).toBe(true);
    await db.insert("notes", { id: "c", title: "ok", done: true });
    expect((await db.query("notes", { filter: (q) => q.eq("done", true) })).data).toEqual([
      { id: "c", title: "ok", done: true },
    ]);
    await expect(db.query("notes")).rejects.toThrow("broken");
  });

  test("declarations name fields that hold single values", () => {
    const storage = {
      read: () => Promise.reject(),
      write: () => Promise.reject(),
      async close() {},
    } as unknown as StorageAdapter;
    expect(() => openTestDB(storage, { indexes: { notes: "done" } as never })).toThrow(
      "Indexes must be lists",
    );
    expect(() => openTestDB(storage, { indexes: { notes: [["done", "done"]] } })).toThrow(
      "Indexes must be lists",
    );
    // @ts-expect-error `object` holds any JSON, which an index cannot match by equality.
    void collection({ schema: type<Note>(), key: "id", indexes: ["object"] });
    // @ts-expect-error Indexes name fields of the collection's type.
    void collection({ schema: type<Note>(), key: "id", indexes: [["done", "missing"]] });
  });
});
