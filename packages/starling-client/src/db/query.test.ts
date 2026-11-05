import { describe, expect, test } from "vite-plus/test";
import { reopenDB, receive, create, update, remove, testDB } from "./test-utils";
import type { Note, TestDB } from "./test-utils";
import type { QueryOptions } from "./query";

describe("keyed lookups", () => {
  test(`lookup uses the entity key and returns only application fields`, async () => {
    const { db } = await testDB();
    await db.insert("notes", { id: "target", title: "A different value", status: null });
    await db.insert("notes", { id: "other", title: "target" });
    await db.insert("tasks", { id: "target", title: "Other collection" });
    expect(await db.get("notes", "target")).toEqual({
      id: "target",
      title: "A different value",
      status: null,
    });
    expect(await db.get("tasks", "target")).toEqual({
      id: "target",
      title: "Other collection",
    });
    expect(await db.get("notes", "missing")).toBeUndefined();
  });

  test(`lookup respects permanent deletion, field merges and empty records`, async () => {
    const { db } = await testDB();
    await receive(db["~sync"], create("empty", {}));
    // Records synced without their key field still read with it.
    expect(await db.get("notes", "empty")).toEqual({ id: "empty" } as Note);
    await db.insert("notes", { id: "a", title: "Original", done: true, status: null });
    await receive(
      db["~sync"],
      create("a", { title: "Original", done: true, status: null }),
      update("a", { done: false }),
    );
    expect(await db.get("notes", "a")).toEqual({
      id: "a",
      title: "Original",
      done: false,
      status: null,
    });
    await db.delete("notes", "a");
    expect(await db.get("notes", "a")).toBeUndefined();
    await expect(db.insert("notes", { id: "a", title: "Reused" })).rejects.toThrow(
      "cannot be reused",
    );
    expect(await db.get("notes", "a")).toBeUndefined();
    await expect(db.get("notes", 1 as never)).rejects.toThrow("Record ID must be a string");
  });
});

describe("collection reads", () => {
  test(`full reads preserve lifecycle and ordering`, async () => {
    const { db } = await testDB();
    const fields = {
      title: "Wide",
      ...Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`field-${i}`, i])),
    };
    await db.transaction(async (tx) => {
      for (let i = 0; i < 64; i++)
        await tx.insert("notes", { id: String(i).padStart(3, "0"), title: String(i) });
    });
    await receive(db["~sync"], remove(""), create("wide", fields), create("empty", {}));
    await db.update("notes", "000", { title: "Updated", status: null });
    await db.delete("notes", "001");
    // A remote update ordered before the local create reached the server cannot apply.
    await receive(db["~sync"], update("000", { title: "Remote", score: 1 }));
    await db.insert("tasks", { id: "unrelated", title: "Another collection" });

    const expected = [
      { id: "000", title: "Updated", status: null },
      ...Array.from({ length: 62 }, (_, i) => ({
        id: String(i + 2).padStart(3, "0"),
        title: String(i + 2),
      })),
      // Reads fill in the key field of records synced without it.
      { id: "empty" },
      { ...fields, id: "wide" },
    ];
    expect(await db.query("notes")).toEqual(expected as Note[]);
    expect(await db.get("notes", "wide")).toEqual({ ...fields, id: "wide" });
  });

  test(`deleted history stays out of visible queries`, async () => {
    const { db } = await testDB();
    await db.transaction(async (tx) => {
      for (let i = 0; i < 1000; i++) {
        const id = String(i).padStart(4, "0");
        await tx.insert("notes", { id, title: "Gone", done: false });
        await tx.delete("notes", id);
      }
    });
    expect(await db.query("notes")).toEqual([]);
    expect(await db.query("notes", { where: { done: false } })).toEqual([]);
    expect(await db.query("notes", { limit: 1 })).toEqual([]);
    await db.insert("notes", { id: "zz-live", title: "Visible" });
    expect(await db.query("notes", { limit: 1 })).toEqual([{ id: "zz-live", title: "Visible" }]);
    await db.transaction(async (tx) => {
      await tx.delete("notes", "zz-live");
      expect(await tx.query("notes")).toEqual([]);
      await tx.insert("notes", { id: "zz-replacement", title: "Replacement" });
      expect(await tx.query("notes", { limit: 1 })).toEqual([
        { id: "zz-replacement", title: "Replacement" },
      ]);
      await tx.delete("notes", "zz-replacement");
    });
    // Later creates and updates cannot revive deletion.
    await receive(
      db["~sync"],
      create("0000", { title: "Late" }),
      update("0000", { title: "Later" }),
    );
    expect(await db.query("notes")).toEqual([]);
  });
});

describe("filters", () => {
  test("query reads the state in entity-ID order", async () => {
    const { name, db } = await testDB();

    await db.insert("notes", { id: "note-2", title: "First", done: false });
    await db.insert("notes", { id: "note-1", title: "Remove me" });
    await db.insert("tasks", { id: "task-1", title: "Other collection" });
    await db.update("notes", "note-2", { title: "Revised" });
    await db.delete("notes", "note-1");
    await db.insert("notes", { id: "note-3", title: "Third" });
    await db.insert("notes", { id: "note-0", title: "Replacement" });

    expect(await db.query("notes")).toEqual([
      { id: "note-0", title: "Replacement" },
      { id: "note-2", title: "Revised", done: false },
      { id: "note-3", title: "Third" },
    ]);
    expect(await db.query("tasks")).toEqual([{ id: "task-1", title: "Other collection" }]);

    const reopened = await reopenDB(name);
    expect(await reopened.query("notes")).toEqual([
      { id: "note-0", title: "Replacement" },
      { id: "note-2", title: "Revised", done: false },
      { id: "note-3", title: "Third" },
    ]);
  });

  test("query combines scalar comparisons over updated records", async () => {
    const { db } = await testDB();
    await db.insert("notes", { id: "one", title: "First", done: true, score: 2 });
    await db.insert("notes", { id: "two", title: "Second", done: true, score: 8 });
    await db.insert("notes", { id: "three", title: "Priority", done: true, score: 1 });
    await db.insert("notes", { id: "four", title: "Fourth", done: false, score: 9 });
    await db.insert("tasks", { id: "other", title: "Second" });
    await db.update("notes", "one", { score: 10 });

    expect(
      await db.query("notes", {
        where: [
          { done: true, score: { gte: 8 } },
          { done: true, title: "Priority" },
        ],
      }),
    ).toEqual([
      { id: "one", title: "First", done: true, score: 10 },
      { id: "three", title: "Priority", done: true, score: 1 },
      { id: "two", title: "Second", done: true, score: 8 },
    ]);
    expect(
      (await db.query("notes", { where: { score: { lt: 8 } } })).map((note) => note.title),
    ).toEqual(["Priority"]);
    expect((await db.query("notes", { where: { done: false } })).map((note) => note.title)).toEqual(
      ["Fourth"],
    );

    await db.delete("notes", "two");
    expect((await db.query("notes", { where: { done: true } })).map((note) => note.title)).toEqual([
      "First",
      "Priority",
    ]);
  });

  test("query distinguishes missing and null fields", async () => {
    const { db } = await testDB();
    await db.insert("notes", { id: "missing", title: "Missing" });
    await db.insert("notes", { id: "null", title: "Null", status: null });
    await db.insert("notes", { id: "ready", title: "Ready", status: "ready" });

    expect(
      (await db.query("notes", { where: { status: null } })).map((note) => note.title),
    ).toEqual(["Null"]);
  });

  test("all scalar comparisons require eligible compatible values", async () => {
    const { db } = await testDB();
    await db.insert("notes", { id: "a", title: "Alpha", score: 2, status: null });
    await db.insert("notes", { id: "b", title: "Beta", score: 4, done: true });
    await db.insert("notes", { id: "c", title: "Gamma", score: 8, done: false });
    expect(
      (await db.query("notes", { where: { score: { lte: 4 } } })).map((note) => note.title),
    ).toEqual(["Alpha", "Beta"]);
    expect(
      (await db.query("notes", { where: { score: { gt: 4 } } })).map((note) => note.title),
    ).toEqual(["Gamma"]);
    expect(
      (await db.query("notes", { where: { title: { gte: "Beta" } } })).map((note) => note.title),
    ).toEqual(["Beta", "Gamma"]);
    expect(
      (await db.query("notes", { where: { title: { lt: "Beta" } } })).map((note) => note.title),
    ).toEqual(["Alpha"]);
    expect(await db.query("notes", { where: { score: { lt: "4" as never } } })).toEqual([]);
    // A value the schema refuses, as another device may have written it.
    await receive(db["~sync"], create("d", { title: "Delta", score: { number: 2 } }));
    expect(
      (await db.query("notes", { where: { score: { gte: 0 } } })).map((note) => note.title),
    ).toEqual(["Alpha", "Beta", "Gamma"]);
  });

  test("invalid where clauses reject", async () => {
    const { db } = await testDB();
    await expect(db.query("notes", { where: "done" as never })).rejects.toThrow("object");
    await expect(db.query("notes", { where: {} })).rejects.toThrow("must hold a condition");
    await expect(db.query("notes", { where: [] })).rejects.toThrow("empty array");
    await expect(db.query("notes", { where: { score: {} } })).rejects.toThrow("operator");
    // A typo in an operator must not quietly match more records.
    for (const operator of ["gtee", "ne", "has", "contains"])
      await expect(
        db.query("notes", { where: { score: { [operator]: 3 } as never } }),
      ).rejects.toThrow(`Unknown query operator "${operator}"`);
    // Nor must a value the caller has not set yet.
    await expect(db.query("notes", { where: { title: undefined } })).rejects.toThrow("scalar");
    await expect(db.query("notes", { where: { score: NaN } })).rejects.toThrow("scalar");
    await expect(db.query("notes", { where: { score: { gt: null as never } } })).rejects.toThrow(
      "range",
    );
    await expect(db.query("notes", { where: { tags: ["a"] as never } })).rejects.toThrow(
      "operators",
    );
  });
});

describe("counts", () => {
  /** What `countBy` must return: matching records grouped in JavaScript by a field's value. */
  async function groupInJS(db: TestDB, field: keyof Note, where?: QueryOptions<Note>["where"]) {
    const counts = new Map<unknown, number>();
    for (const note of await db.query("notes", { where })) {
      const value = note[field];
      const key = value === null || typeof value !== "object" ? value : undefined;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }

  test("countBy agrees with query, missing and null fields and mixed types included", async () => {
    const { db } = await testDB();
    await db.insert("notes", { id: "missing", title: "Missing" });
    await db.insert("notes", { id: "null", title: "Null", status: null, done: true });
    await db.insert("notes", { id: "ready", title: "Ready", status: "ready", done: true });
    await db.insert("notes", { id: "ready-2", title: "Ready", status: "ready" });
    await db.insert("notes", { id: "gone", title: "Gone", status: "ready" });
    await db.delete("notes", "gone");
    await db.insert("tasks", { id: "task", title: "Ready" });
    // Types the schema refuses, as records from other app versions may hold.
    await receive(
      db["~sync"],
      create("true", { title: "True", status: true }),
      create("one", { title: "One", status: 1 }),
      create("text-one", { title: "Text one", status: "1" }),
      create("array", { title: "Array", status: ["ready"] }),
    );

    for (const where of [undefined, { done: true }, { title: { gt: "Ready" } }, { id: "none" }]) {
      expect(await db.countBy("notes", "status", { where })).toEqual(
        await groupInJS(db, "status", where),
      );
    }
    expect(await db.countBy("notes", "status")).toEqual(
      new Map<unknown, number>([
        [undefined, 2],
        [null, 1],
        ["ready", 2],
        [true, 1],
        [1, 1],
        ["1", 1],
      ]),
    );
    expect(await db.countBy("notes", "title", { where: { status: "ready" } })).toEqual(
      new Map([["Ready", 2]]),
    );
    expect(await db.countBy("notes", "id", { where: { done: true } })).toEqual(
      new Map([
        ["null", 1],
        ["ready", 1],
      ]),
    );
  });

  test("counts in a transaction see its earlier writes", async () => {
    const { db } = await testDB();
    await db.insert("notes", { id: "a", title: "A", done: true });
    const counts = await db.transaction(async (tx) => {
      await tx.insert("notes", { id: "b", title: "B", done: true });
      await tx.update("notes", "a", { done: false });
      return await tx.countBy("notes", "done");
    });
    expect(counts).toEqual(
      new Map([
        [false, 1],
        [true, 1],
      ]),
    );
  });

  test("invalid count options reject", async () => {
    const { db } = await testDB();
    await expect(
      db.countBy("notes", "status", { where: { title: { near: "A" } as never } }),
    ).rejects.toThrow("Unknown query operator");
    await expect(db.countBy("notes", "status", "done" as never)).rejects.toThrow(
      "must be an object",
    );
    await expect(db.countBy("notes", 'a"b' as never)).rejects.toThrow("double quote");
    await expect(db.countBy("notes", 1 as never)).rejects.toThrow("must be a string");
    await expect(db.countBy("missing" as never, "status")).rejects.toThrow(
      "Unknown collection: missing",
    );
  });
});

describe("limits", () => {
  test("a limit reads the first matches in order, transaction writes included", async () => {
    const { db } = await testDB();
    await receive(
      db["~sync"],
      create("a", { title: "A", done: false }),
      remove("b"),
      create("d", { title: "D", done: true }),
      create("e", { title: "E", done: false }),
      create("f", { title: "F", done: true }),
    );
    expect(await db.query("notes", { limit: 1, where: { done: true } })).toEqual([
      { id: "d", title: "D", done: true },
    ]);
    expect((await db.query("notes", { limit: 3 })).map((note) => note.title)).toEqual([
      "A",
      "D",
      "E",
    ]);
    expect(await db.query("notes", { limit: 10, where: { done: true } })).toHaveLength(2);
    await db.transaction(async (tx) => {
      await tx.insert("notes", { id: "c", title: "C", done: true });
      expect(await tx.query("notes", { limit: 1, where: { done: true } })).toEqual([
        { id: "c", title: "C", done: true },
      ]);
    });
  });

  test("limits reject unbounded or invalid values", async () => {
    const { db } = await testDB();
    for (const invalid of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(db.query("notes", { limit: invalid })).rejects.toThrow("positive safe integer");
    }
  });
});

describe("ordering", () => {
  const titles = (notes: Pick<Note, "title">[]) => notes.map(({ title }) => title);

  test(`records sort by value, then ID, and limits take the first of that order`, async () => {
    const { db } = await testDB();
    await db.transaction(async (tx) => {
      // IDs run against the sort order, so only the sort decides positions.
      const scores: [string, Note["score"] | undefined][] = [
        ["e", 2],
        ["d", -1],
        ["c", 2.5],
        ["b", 2],
        ["a", 0],
        ["f", undefined],
      ];
      for (const [id, score] of scores)
        await tx.insert("notes", {
          id,
          title: id.toUpperCase(),
          ...(score === undefined ? {} : { score }),
        });
    });
    // Ties keep ID order; the record without a score is left out.
    const ascending = ["D", "A", "B", "E", "C"];
    expect(titles(await db.query("notes", { orderBy: { field: "score" } }))).toEqual(ascending);
    expect(
      titles(await db.query("notes", { orderBy: { field: "score", direction: "desc" } })),
    ).toEqual([...ascending].reverse());
    for (const limit of [1, 2, 4, 10]) {
      expect(titles(await db.query("notes", { orderBy: { field: "score" }, limit }))).toEqual(
        ascending.slice(0, limit),
      );
      expect(
        titles(await db.query("notes", { orderBy: { field: "score", direction: "desc" }, limit })),
      ).toEqual([...ascending].reverse().slice(0, limit));
    }
    // Filters, including ranges on the sort field, narrow the order.
    expect(
      titles(
        await db.query("notes", {
          where: { score: { gte: 2 } },
          orderBy: { field: "score" },
          limit: 2,
        }),
      ),
    ).toEqual(["B", "E"]);
  });

  test("mixed types sort null, false, true, numbers, then strings; strings by code unit", async () => {
    const { db } = await testDB();
    const values: [string, string | number | boolean | null][] = [
      ["a", "b"],
      ["b", "B"],
      ["c", 10],
      ["d", null],
      ["e", true],
      ["f", false],
      ["g", -3],
      ["h", "a"],
    ];
    // Types the schema refuses, as records from other app versions may hold.
    await receive(
      db["~sync"],
      ...values.map(([id, status]) => create(id, { id, title: id, status })),
    );
    expect(titles(await db.query("notes", { orderBy: { field: "status" } }))).toEqual([
      "d",
      "f",
      "e",
      "g",
      "c",
      "b",
      "h",
      "a",
    ]);
  });

  test("sorts see transaction writes", async () => {
    const { db } = await testDB();
    await db.insert("notes", { id: "a", title: "xxx", score: 3 });
    await db.insert("notes", { id: "b", title: "y", score: 2 });
    expect(titles(await db.query("notes", { orderBy: { field: "score" } }))).toEqual(["y", "xxx"]);
    expect(
      await db.transaction(async (tx) => {
        await tx.insert("notes", { id: "c", title: "z", score: 0 });
        return titles(await tx.query("notes", { orderBy: { field: "score" }, limit: 1 }));
      }),
    ).toEqual(["z"]);
  });

  test("ordered queries reject invalid orders", async () => {
    const { db } = await testDB();
    for (const orderBy of [null, {}, { field: 1 }, { field: "score", direction: "up" }]) {
      await expect(db.query("notes", { orderBy } as never)).rejects.toThrow(
        "Order must name a field",
      );
    }
    // @ts-expect-error Only fields holding a single value can be sorted.
    void (() => db.query("notes", { orderBy: { field: "object" } }));
  });
});
