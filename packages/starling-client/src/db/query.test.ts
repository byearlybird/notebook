import { describe, expect, test as baseTest } from "vite-plus/test";
import "fake-indexeddb/auto";
import {
  testDB as createTestDB,
  backends,
  reopenDB,
  receive,
  create,
  update,
  remove,
} from "./test-utils";
import type { Note } from "./test-utils";
import { readEntities, readEntity } from "./query";
import type {
  QueryBuilder,
  QueryCondition,
  QueryCursor,
  QueryOptions,
  QueryResult,
  Upgrade,
} from "./query";
import type { Key, StorageReader } from "./storage";
import { defineIndexes } from "./indexes";

const asStored: Upgrade = (stored) => stored;
const noIndexes = defineIndexes(
  {},
  () => asStored,
  () => undefined,
);

describe("keyed lookups", () => {
  for (const backend of backends) {
    baseTest(
      `${backend}: lookup uses the entity key and returns only application fields`,
      async () => {
        const { db, storage } = await createTestDB(backend);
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

        // A keyed lookup must not enumerate other entities, regardless of collection size.
        await storage.read(async (tx) => {
          const reads: Key[] = [];
          const reader: StorageReader = {
            get(key) {
              reads.push(key);
              return tx.get(key);
            },
            getMany(keys) {
              reads.push(...keys);
              return tx.getMany(keys);
            },
            scan() {
              throw new Error("Keyed lookups must not enumerate entities");
            },
          };
          expect(await readEntity(reader, "notes", "target", asStored)).toEqual({
            id: "target",
            title: "A different value",
            status: null,
          });
          expect(reads.every((key) => key[1] === "notes" && key[2] === "target")).toBe(true);
        });
      },
    );

    baseTest(
      `${backend}: lookup respects permanent deletion, field merges and empty records`,
      async () => {
        const { db } = await createTestDB(backend);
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
      },
    );
  }
});

describe("collection reads", () => {
  for (const backend of backends) {
    baseTest(
      `${backend}: full reads preserve lifecycle and ordering across bounded storage pages`,
      async () => {
        const { db, storage } = await createTestDB(backend);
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

        const stored = [
          { id: "000", title: "Updated", status: null },
          ...Array.from({ length: 62 }, (_, i) => ({
            id: String(i + 2).padStart(3, "0"),
            title: String(i + 2),
          })),
          {},
          fields,
        ];
        // Reads through the collection fill in the key field of records synced without it.
        const expected = stored.map((note, i) =>
          i === 63 ? { id: "empty" } : i === 64 ? { ...fields, id: "wide" } : note,
        );
        expect((await db.query("notes")).data).toEqual(expected as Note[]);
        expect(await db.get("notes", "wide")).toEqual({ ...fields, id: "wide" });
        await storage.read(async (tx) => {
          let batches = 0;
          const reader: StorageReader = {
            get(key) {
              return tx.get(key);
            },
            getMany(keys) {
              return tx.getMany(keys);
            },
            scan(range, options) {
              expect(range).toEqual({ prefix: ["live", "notes"] });
              expect(options.limit).toBeLessThanOrEqual(128);
              batches++;
              return tx.scan(range, options);
            },
          };
          expect((await readEntities(reader, "notes", {}, asStored, noIndexes)).data).toEqual(
            stored,
          );
          expect(batches).toBe(1);
        });
      },
    );

    baseTest(`${backend}: deleted history costs visible queries no work`, async () => {
      const { db, storage } = await createTestDB(backend);
      await db.transaction(async (tx) => {
        for (let i = 0; i < 1000; i++) {
          const id = String(i).padStart(4, "0");
          await tx.insert("notes", { id, title: "Gone", done: false });
          await tx.delete("notes", id);
        }
      });
      await storage.read(async (tx) => {
        let scans = 0;
        const reader: StorageReader = {
          get() {
            throw new Error("Empty reads must not look up entities");
          },
          getMany() {
            throw new Error("Empty reads must not look up entities");
          },
          scan(range, options) {
            expect(range).toEqual({ prefix: ["live", "notes"] });
            scans++;
            return tx.scan(range, options);
          },
        };
        expect((await readEntities(reader, "notes", {}, asStored, noIndexes)).data).toEqual([]);
        expect(
          (
            await readEntities<Note>(
              reader,
              "notes",
              { filter: (q) => q.eq("done", false) },
              asStored,
              noIndexes,
            )
          ).data,
        ).toEqual([]);
        expect(await readEntities(reader, "notes", { limit: 1 }, asStored, noIndexes)).toEqual({
          data: [],
          cursor: null,
        });
        expect(scans).toBe(3);
      });
      await db.insert("notes", { id: "zz-live", title: "Visible" });
      expect(await db.query("notes", { limit: 1 })).toEqual({
        data: [{ id: "zz-live", title: "Visible" }],
        cursor: null,
      });
      await db.transaction(async (tx) => {
        await tx.delete("notes", "zz-live");
        expect((await tx.query("notes")).data).toEqual([]);
        await tx.insert("notes", { id: "zz-replacement", title: "Replacement" });
        expect(await tx.query("notes", { limit: 1 })).toEqual({
          data: [{ id: "zz-replacement", title: "Replacement" }],
          cursor: null,
        });
        await tx.delete("notes", "zz-replacement");
      });
      // Later creates and updates cannot revive deletion.
      await receive(
        db["~sync"],
        create("0000", { title: "Late" }),
        update("0000", { title: "Later" }),
      );
      expect((await db.query("notes")).data).toEqual([]);
    });
  }
});

describe("filters", () => {
  for (const backend of backends) {
    const testDB = () => createTestDB(backend);
    const test = (title: string, run: () => Promise<void>) => baseTest(`${backend}: ${title}`, run);

    test("query reads the state in entity-ID order", async () => {
      const { name, db } = await testDB();

      await db.insert("notes", { id: "note-2", title: "First", done: false });
      await db.insert("notes", { id: "note-1", title: "Remove me" });
      await db.insert("tasks", { id: "task-1", title: "Other collection" });
      await db.update("notes", "note-2", { title: "Revised" });
      await db.delete("notes", "note-1");
      await db.insert("notes", { id: "note-3", title: "Third" });
      await db.insert("notes", { id: "note-0", title: "Replacement" });

      expect((await db.query("notes")).data).toEqual([
        { id: "note-0", title: "Replacement" },
        { id: "note-2", title: "Revised", done: false },
        { id: "note-3", title: "Third" },
      ]);
      expect((await db.query("tasks")).data).toEqual([{ id: "task-1", title: "Other collection" }]);

      const reopened = backend === "memory" ? db : await reopenDB(backend, name);
      expect((await reopened.query("notes")).data).toEqual([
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
        (
          await db.query("notes", {
            filter: (q) =>
              q.and(q.eq("done", true), q.or(q.gte("score", 8), q.eq("title", "Priority"))),
          })
        ).data,
      ).toEqual([
        { id: "one", title: "First", done: true, score: 10 },
        { id: "three", title: "Priority", done: true, score: 1 },
        { id: "two", title: "Second", done: true, score: 8 },
      ]);
      expect(
        (await db.query("notes", { filter: (q) => q.lt("score", 8) })).data.map(
          (note) => note.title,
        ),
      ).toEqual(["Priority"]);
      expect(
        (await db.query("notes", { filter: (q) => q.ne("done", true) })).data.map(
          (note) => note.title,
        ),
      ).toEqual(["Fourth"]);

      await db.delete("notes", "two");
      expect(
        (await db.query("notes", { filter: (q) => q.eq("done", true) })).data.map(
          (note) => note.title,
        ),
      ).toEqual(["First", "Priority"]);
    });

    test("query distinguishes missing and null fields", async () => {
      const { db } = await testDB();
      await db.insert("notes", { id: "missing", title: "Missing" });
      await db.insert("notes", { id: "null", title: "Null", status: null });
      await db.insert("notes", { id: "ready", title: "Ready", status: "ready" });

      expect(
        (await db.query("notes", { filter: (q) => q.eq("status", null) })).data.map(
          (note) => note.title,
        ),
      ).toEqual(["Null"]);
      expect(
        (await db.query("notes", { filter: (q) => q.ne("status", null) })).data.map(
          (note) => note.title,
        ),
      ).toEqual(["Ready"]);
    });

    test("all scalar comparisons require eligible compatible values", async () => {
      const { db } = await testDB();
      await db.insert("notes", { id: "a", title: "Alpha", score: 2, status: null });
      await db.insert("notes", { id: "b", title: "Beta", score: 4, done: true });
      await db.insert("notes", { id: "c", title: "Gamma", score: 8, done: false });
      expect(
        (await db.query("notes", { filter: (q) => q.lte("score", 4) })).data.map(
          (note) => note.title,
        ),
      ).toEqual(["Alpha", "Beta"]);
      expect(
        (await db.query("notes", { filter: (q) => q.gt("score", 4) })).data.map(
          (note) => note.title,
        ),
      ).toEqual(["Gamma"]);
      expect(
        (await db.query("notes", { filter: (q) => q.gte("title", "Beta") })).data.map(
          (note) => note.title,
        ),
      ).toEqual(["Beta", "Gamma"]);
      expect(
        (await db.query("notes", { filter: (q) => q.lt("title", "Beta") })).data.map(
          (note) => note.title,
        ),
      ).toEqual(["Alpha"]);
      expect(
        (await db.query("notes", { filter: (q) => q.ne("done", false) })).data.map(
          (note) => note.title,
        ),
      ).toEqual(["Beta"]);
      expect(
        (await db.query("notes", { filter: (q) => q.lt("score", "4" as never) })).data,
      ).toEqual([]);
      await db.update("notes", "a", { score: { number: 2 } as never });
      expect(
        (await db.query("notes", { filter: (q) => q.ne("score", 2) })).data.map(
          (note) => note.title,
        ),
      ).toEqual(["Beta", "Gamma"]);
    });

    test("array membership and case-insensitive text conditions combine with comparisons", async () => {
      const { db } = await testDB();
      await db.insert("notes", { id: "a", title: "Login fails", tags: ["bug", "ui"], done: false });
      await db.insert("notes", { id: "b", title: "Docs for LOGIN", tags: ["docs"], done: false });
      await db.insert("notes", { id: "c", title: "Dark mode", tags: ["ui"], done: true });
      await db.insert("notes", { id: "d", title: "No tags", object: ["ui"] as never });
      const titles = async (filter: QueryOptions<Note>["filter"]) =>
        (await db.query("notes", { filter })).data.map((note) => note.title);

      expect(await titles((q) => q.has("tags", "ui"))).toEqual(["Login fails", "Dark mode"]);
      expect(await titles((q) => q.contains("title", "login"))).toEqual([
        "Login fails",
        "Docs for LOGIN",
      ]);
      expect(await titles((q) => q.contains("title", "LoGiN"))).toEqual([
        "Login fails",
        "Docs for LOGIN",
      ]);
      expect(
        await titles((q) =>
          q.and(q.has("tags", "ui"), q.eq("done", false), q.contains("title", "fail")),
        ),
      ).toEqual(["Login fails"]);
      expect(await titles((q) => q.or(q.has("tags", "docs"), q.contains("title", "dark")))).toEqual(
        ["Docs for LOGIN", "Dark mode"],
      );
      // Neither applies to a value of the wrong shape.
      expect(await titles((q) => q.has("title" as never, "Login fails" as never))).toEqual([]);
      expect(await titles((q) => q.contains("tags" as never, "ui"))).toEqual([]);
      // An empty text matches every string.
      expect(await titles((q) => q.contains("title", ""))).toEqual([
        "Login fails",
        "Docs for LOGIN",
        "Dark mode",
        "No tags",
      ]);
    });

    test("membership and text conditions page and sort like any other filter", async () => {
      const { db } = await testDB();
      for (let i = 0; i < 6; i++)
        await db.insert("notes", {
          id: `n${i}`,
          title: i % 2 ? `Match ${i}` : `Other ${i}`,
          score: 10 - i,
          tags: i % 2 ? ["x"] : [],
        });
      const options: QueryOptions<Note> = {
        filter: (q) => q.and(q.has("tags", "x"), q.contains("title", "match")),
        orderBy: { field: "score" },
        limit: 2,
      };
      const first = await db.query("notes", options);
      expect(first.data.map((note) => note.id)).toEqual(["n5", "n3"]);
      const second = await db.query("notes", { ...options, cursor: first.cursor });
      expect(second).toEqual({ data: [expect.objectContaining({ id: "n1" })], cursor: null });
    });

    test("a text condition on the sort field does not bound an index scan", async () => {
      const { db } = await createTestDB(backend, { indexes: { notes: ["title"] } });
      for (const title of ["beta", "Alpha", "zeta"]) await db.insert("notes", { id: title, title });
      const { data } = await db.query("notes", {
        filter: (q) => q.contains("title", "ta"),
        orderBy: { field: "title" },
      });
      expect(data.map((note) => note.title)).toEqual(["beta", "zeta"]);
    });

    test("invalid filters and helper tokens from another build reject", async () => {
      const { db } = await testDB();
      await expect(db.query("notes", { filter: {} as never })).rejects.toThrow("callback");
      // Options are an object; a bare filter callback is not accepted.
      await expect(db.query("notes", ((q: never) => q) as never)).rejects.toThrow(
        "Query options must be an object",
      );
      await expect(db.query("notes", { filter: () => ({}) as never })).rejects.toThrow(
        "helper-built",
      );
      await expect(db.query("notes", { filter: (q) => q.and() })).rejects.toThrow("requires");
      await expect(db.query("notes", { filter: (q) => q.eq("score", NaN) })).rejects.toThrow(
        "scalar",
      );
      await expect(
        db.query("notes", { filter: (q) => q.gt("score", null as never) }),
      ).rejects.toThrow("range");
      await expect(
        db.query("notes", { filter: (q) => q.has("tags", {} as never) }),
      ).rejects.toThrow("scalar");
      await expect(
        db.query("notes", { filter: (q) => q.contains("title", 4 as never) }),
      ).rejects.toThrow("string");
      let token: QueryCondition | undefined;
      await db.query("notes", {
        filter: (q) => {
          token = q.eq("done", true);
          return token;
        },
      });
      await expect(db.query("notes", { filter: () => token! })).rejects.toThrow("helper-built");
    });
  }
});

describe("pagination", () => {
  for (const backend of backends) {
    const testDB = () => createTestDB(backend);
    const test = (title: string, run: () => Promise<void>) => baseTest(`${backend}: ${title}`, run);

    test("pages skip nonmatches and deletions, and a cursor means another match follows", async () => {
      const { db } = await testDB();
      await receive(
        db["~sync"],
        create("a", { title: "A", done: false }),
        remove("b"),
        create("d", { title: "D", done: true }),
        create("e", { title: "E", done: false }),
        create("f", { title: "F", done: true }),
      );
      const filter = (q: QueryBuilder<Note>) => q.eq("done", true);
      const first = await db.query("notes", { limit: 1, filter });
      expect(first.data).toEqual([{ id: "d", title: "D", done: true }]);
      expect(first.cursor?.after).toBe("d");
      const second = await db.query("notes", { limit: 1, filter, cursor: first.cursor });
      expect(second.data).toEqual([{ id: "f", title: "F", done: true }]);
      expect(second.cursor).toBeNull();
      let cursor: QueryCursor | null = null;
      const titles: string[] = [];
      do {
        const page: QueryResult<{ title: string }> = await db.query("notes", { limit: 1, cursor });
        titles.push(...page.data.map((note) => note.title));
        cursor = page.cursor;
      } while (cursor);
      expect(titles).toEqual(["A", "D", "E", "F"]);
    });

    test("projections contain only present selected fields, preserving null and explicit empty selection", async () => {
      const { db } = await testDB();
      await db.insert("notes", { id: "a", title: "A", status: null });
      const page = await db.query("notes", {
        limit: 2,
        fields: ["status", "done"],
        filter: (q) => q.eq("title", "A"),
      });
      expect(page).toEqual({ data: [{ status: null }], cursor: null });
      expect((await db.query("notes", { limit: 1, fields: [] })).data).toEqual([{}]);
      await db.delete("notes", "a");
      await db.insert("notes", { id: "replacement", title: "Replacement" });
      expect((await db.query("notes", { limit: 1, fields: ["status", "title"] })).data).toEqual([
        { title: "Replacement" },
      ]);
    });

    test("continuations bind to collection, filter and normalized projection", async () => {
      const { db } = await testDB();
      await db.insert("notes", { id: "a", title: "A", done: true });
      await db.insert("notes", { id: "b", title: "B", done: true });
      const first = await db.query("notes", {
        limit: 1,
        fields: ["title", "done"],
        filter: (q) => q.eq("done", true),
      });
      expect(first.cursor).not.toBeNull();
      expect(
        (
          await db.query("notes", {
            limit: 5,
            fields: ["done", "title", "title"],
            filter: (q) => q.eq("done", true),
            cursor: JSON.parse(JSON.stringify(first.cursor)),
          })
        ).data,
      ).toEqual([{ title: "B", done: true }]);
      await expect(
        db.query("notes", {
          limit: 1,
          fields: ["title", "done"],
          filter: (q) => q.eq("done", false),
          cursor: first.cursor,
        }),
      ).rejects.toThrow("same collection");
      await expect(
        db.query("notes", {
          limit: 1,
          fields: ["title"],
          filter: (q) => q.eq("done", true),
          cursor: first.cursor,
        }),
      ).rejects.toThrow("same collection");
      await expect(db.query("tasks", { limit: 1, cursor: first.cursor })).rejects.toThrow(
        "same collection",
      );
    });

    test("each continuation reads current state and transaction pages see preceding writes", async () => {
      const { db } = await testDB();
      await db.insert("notes", { id: "a", title: "A" });
      await db.insert("notes", { id: "b", title: "B" });
      const first = await db.query("notes", { limit: 1 });
      await db.update("notes", "b", { title: "Current" });
      expect((await db.query("notes", { limit: 1, cursor: first.cursor })).data).toEqual([
        { id: "b", title: "Current" },
      ]);
      await db.transaction(async (tx) => {
        await tx.insert("notes", { id: "c", title: "C", done: true });
        expect(
          (
            await tx.query("notes", {
              limit: 1,
              filter: (q) => q.eq("done", true),
              fields: ["title"],
            })
          ).data,
        ).toEqual([{ title: "C" }]);
        await tx.delete("notes", "c");
        expect(
          (await tx.query("notes", { limit: 1, filter: (q) => q.eq("done", true) })).data,
        ).toEqual([]);
      });
    });

    test("limits reject unbounded or invalid values", async () => {
      const { db } = await testDB();
      for (const invalid of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
        await expect(db.query("notes", { limit: invalid })).rejects.toThrow(
          "positive safe integer",
        );
      }
      expect(await db.query("notes", { limit: 1 })).toEqual({ data: [], cursor: null });
    });
  }
});

describe("ordering", () => {
  const titles = (notes: Pick<Note, "title">[]) => notes.map(({ title }) => title);
  /** Reads every page of an ordered query, `limit` records at a time. */
  async function walk(
    db: Awaited<ReturnType<typeof createTestDB>>["db"],
    options: { limit: number } & Omit<QueryOptions<Note>, "limit" | "cursor">,
  ) {
    const seen: string[] = [];
    let cursor: QueryCursor | null = null;
    do {
      const page: QueryResult<Note> = await db.query("notes", {
        ...options,
        cursor,
      } as QueryOptions<Note>);
      expect(page.data.length).toBeLessThanOrEqual(options.limit);
      seen.push(...titles(page.data));
      cursor = page.cursor;
    } while (cursor);
    return seen;
  }

  for (const backend of backends) {
    baseTest(
      `${backend}: records sort by value, then ID, and pages walk the same order`,
      async () => {
        const { db } = await createTestDB(backend);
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
        expect(titles((await db.query("notes", { orderBy: { field: "score" } })).data)).toEqual(
          ascending,
        );
        expect(
          titles(
            (await db.query("notes", { orderBy: { field: "score", direction: "desc" } })).data,
          ),
        ).toEqual([...ascending].reverse());
        for (const limit of [1, 2, 4, 10]) {
          expect(await walk(db, { orderBy: { field: "score" }, limit })).toEqual(ascending);
          expect(await walk(db, { orderBy: { field: "score", direction: "desc" }, limit })).toEqual(
            [...ascending].reverse(),
          );
        }
        // Filters, including ranges on the sort field, narrow the order.
        expect(
          titles(
            (
              await db.query("notes", {
                filter: (q) => q.gte("score", 2),
                orderBy: { field: "score" },
                limit: 2,
              })
            ).data,
          ),
        ).toEqual(["B", "E"]);
      },
    );
  }

  baseTest(
    "mixed types sort null, false, true, numbers, then strings; strings by code unit",
    async () => {
      const { db } = await createTestDB("memory");
      const values: [string, Note["status"] | boolean | number][] = [
        ["a", "b"],
        ["b", "B"],
        ["c", 10],
        ["d", null],
        ["e", true],
        ["f", false],
        ["g", -3],
        ["h", "a"],
      ];
      for (const [id, status] of values)
        await db.insert("notes", { id, title: id, status: status as Note["status"] });
      expect(titles((await db.query("notes", { orderBy: { field: "status" } })).data)).toEqual([
        "d",
        "f",
        "e",
        "g",
        "c",
        "b",
        "h",
        "a",
      ]);
    },
  );

  baseTest(
    "pages continue after the cursor's position while records change between them",
    async () => {
      const { db } = await createTestDB("memory");
      for (const [id, score] of [
        ["a", 1],
        ["b", 2],
        ["c", 3],
        ["d", 4],
      ] as const)
        await db.insert("notes", { id, title: id, score });
      const first = await db.query("notes", { orderBy: { field: "score" }, limit: 2 });
      expect(titles(first.data)).toEqual(["a", "b"]);
      await db.delete("notes", "b");
      await db.insert("notes", { id: "early", title: "early", score: 1.5 });
      await db.insert("notes", { id: "late", title: "late", score: 3.5 });
      // Limits can change between pages; the cursor stays valid after its record is deleted.
      const second = await db.query("notes", {
        orderBy: { field: "score" },
        limit: 5,
        cursor: first.cursor,
      });
      expect([titles(second.data), second.cursor]).toEqual([["c", "late", "d"], null]);
    },
  );

  baseTest(
    "sorts see upgraded records and transaction writes, and projections may omit the sort field",
    async () => {
      const { db } = await createTestDB("memory", {
        upgrade: {
          notes: (stored) =>
            ({ ...stored, score: stored.score ?? (stored.title as string).length }) as Note,
        },
      });
      await db.insert("notes", { id: "a", title: "xxx" });
      await db.insert("notes", { id: "b", title: "y", score: 2 });
      expect(
        (await db.query("notes", { orderBy: { field: "score" }, fields: ["title"] })).data,
      ).toEqual([{ title: "y" }, { title: "xxx" }]);
      expect(
        await db.transaction(async (tx) => {
          await tx.insert("notes", { id: "c", title: "z", score: 0 });
          return titles((await tx.query("notes", { orderBy: { field: "score" }, limit: 1 })).data);
        }),
      ).toEqual(["z"]);
    },
  );

  baseTest("ordered queries reject invalid orders and other queries' cursors", async () => {
    const { db } = await createTestDB("memory");
    for (const id of ["a", "b", "c"]) await db.insert("notes", { id, title: id, score: 1 });
    for (const orderBy of [null, {}, { field: 1 }, { field: "score", direction: "up" }]) {
      await expect(db.query("notes", { orderBy } as never)).rejects.toThrow(
        "Order must name a field",
      );
    }
    const unordered = await db.query("notes", { limit: 1 });
    const ordered = await db.query("notes", { orderBy: { field: "score" }, limit: 1 });
    await expect(
      db.query("notes", { orderBy: { field: "score" }, cursor: unordered.cursor }),
    ).rejects.toThrow("Continuation must use the same");
    await expect(
      db.query("notes", { orderBy: { field: "score", direction: "desc" }, cursor: ordered.cursor }),
    ).rejects.toThrow("Continuation must use the same");
    await expect(db.query("notes", { limit: 1, cursor: ordered.cursor })).rejects.toThrow(
      "Continuation must use the same",
    );
    await expect(
      db.query("notes", {
        orderBy: { field: "score" },
        cursor: { ...ordered.cursor!, after: "not a position" },
      }),
    ).rejects.toThrow("Continuation must use the same");
    // @ts-expect-error Only fields holding a single value can be sorted.
    void (() => db.query("notes", { orderBy: { field: "object" } }));
  });
});
