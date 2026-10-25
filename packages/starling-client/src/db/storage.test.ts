import "fake-indexeddb/auto";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { createIndexedDBStorage } from "./storage-indexeddb";
import { createMemoryStorage } from "./storage-memory";
import { compareBytes, encodeKey } from "./storage";
import type { Entry, Key, Range, StorageAdapter, StorageWriter } from "./storage";

const adapters: StorageAdapter[] = [];
afterEach(async () => {
  for (const storage of adapters.splice(0)) await storage.close();
});
const factories = {
  indexeddb: () => createIndexedDBStorage({ name: `adapter-${crypto.randomUUID()}` }),
  memory: () => createMemoryStorage(),
};

test("indexeddb: scans request bounded batches and keep lookahead key-only", async () => {
  const storage = await open(factories.indexeddb);
  await storage.write((tx) =>
    tx.putMany(Array.from({ length: 257 }, (_, i) => ({ key: ["batch", i], value: i }))),
  );
  // The originals, called with the store as `this` from the spies below.
  // oxlint-disable-next-line typescript/unbound-method
  const getAll = IDBObjectStore.prototype.getAll;
  // oxlint-disable-next-line typescript/unbound-method
  const getAllKeys = IDBObjectStore.prototype.getAllKeys;
  const valueCounts: number[] = [];
  const keyCounts: number[] = [];
  const values = vi.spyOn(IDBObjectStore.prototype, "getAll").mockImplementation(function (
    this: IDBObjectStore,
    query,
    count,
  ) {
    if (typeof count !== "number" || count < 1 || count > 128)
      throw new Error("Unbounded value read");
    valueCounts.push(count);
    return getAll.call(this, query, count);
  });
  const keys = vi.spyOn(IDBObjectStore.prototype, "getAllKeys").mockImplementation(function (
    this: IDBObjectStore,
    query,
    count,
  ) {
    // One key past the page, to learn whether more follow.
    if (typeof count !== "number" || count < 1 || count > 129)
      throw new Error("Unbounded key read");
    keyCounts.push(count);
    return getAllKeys.call(this, query, count);
  });
  try {
    await storage.read(async (tx) => {
      const first = await tx.scan({ prefix: ["batch"] }, { limit: 128 });
      expect(first.items.map((entry) => entry.value)).toEqual(
        Array.from({ length: 128 }, (_, i) => i),
      );
      expect(first.hasMore).toBe(true);
      const second = await tx.scan(
        { prefix: ["batch"] },
        { limit: 128, after: first.items.at(-1)!.key },
      );
      expect(second.items.map((entry) => entry.value)).toEqual(
        Array.from({ length: 128 }, (_, i) => i + 128),
      );
      expect(second.hasMore).toBe(true);
      const third = await tx.scan(
        { prefix: ["batch"] },
        { limit: 128, after: second.items.at(-1)!.key },
      );
      expect(third).toEqual({ items: [{ key: ["batch", 256], value: 256 }], hasMore: false });
    });
    expect(valueCounts).toEqual([128, 128, 128]);
    expect(keyCounts).toEqual([129, 129, 129]);
  } finally {
    values.mockRestore();
    keys.mockRestore();
  }
});

async function open(factory: () => Promise<StorageAdapter>) {
  const storage = await factory();
  adapters.push(storage);
  return storage;
}
for (const [backend, factory] of Object.entries(factories)) {
  test(`${backend}: tuple ordering, prefix boundaries and continuations`, async () => {
    const storage = await open(factory);
    const keys: Key[] = [
      [],
      [Number.MIN_SAFE_INTEGER],
      [-1],
      [0],
      [1],
      [Number.MAX_SAFE_INTEGER],
      [""],
      ["\0"],
      ["a"],
      ["a", -1],
      ["a", ""],
      ["a", "x"],
      ["a\0"],
      ["a/"],
      ["ab"],
      ["\ud800"],
      ["😀"],
      ["\ue000"],
    ];
    await storage.write((tx) =>
      tx.putMany([...keys].reverse().map((key) => ({ key, value: null }))),
    );
    await storage.read(async (tx) => {
      const items: Key[] = [];
      let after: Key | undefined;
      do {
        const page = await tx.scan({ prefix: [] }, { limit: 3, after });
        expect(page.items.length).toBeLessThanOrEqual(3);
        items.push(...page.items.map(({ key }) => key));
        after = page.hasMore ? items.at(-1)! : undefined;
      } while (after);
      expect(items).toEqual(keys);
      const entries = (slice: Key[]) => slice.map((key) => ({ key, value: null }));
      expect(await tx.scan({ prefix: ["a"] }, { limit: 4 })).toEqual({
        items: entries(keys.slice(8, 12)),
        hasMore: false,
      });
      expect(await tx.scan({ prefix: ["a"] }, { limit: 1, after: ["ab"] })).toEqual({
        items: [],
        hasMore: false,
      });
      const page = await tx.scan({ prefix: ["a"] }, { limit: 2 });
      expect(page).toEqual({
        items: keys.slice(8, 10).map((key) => ({ key, value: null })),
        hasMore: true,
      });
      expect(await tx.scan({ prefix: ["a"] }, { limit: 2, after: page.items.at(-1)!.key })).toEqual(
        { items: keys.slice(10, 12).map((key) => ({ key, value: null })), hasMore: false },
      );
    });
  });

  test(`${backend}: scans narrow to bounds and run in either direction`, async () => {
    const storage = await open(factory);
    const keys: Key[] = [
      ["h"],
      ["i"],
      ["i", "a", "1"],
      ["i", "a", "2"],
      ["i", "b"],
      ["i", "b", "1"],
      ["i", "b", "2"],
      ["i", "b", "2", 0],
      ["i", "ba", "1"],
      ["i", "c", "1"],
      ["i", 5, "1"],
      ["j"],
    ];
    await storage.write((tx) => tx.putMany(keys.map((key) => ({ key, value: null }))));
    const compare = (left: Key, right: Key) => compareBytes(encodeKey(left), encodeKey(right));
    const startsWith = (key: Key, prefix: Key) => prefix.every((part, i) => key[i] === part);
    // A bound covers or leaves out a key together with every key extending it.
    const model = ({ prefix, start, end }: Range) =>
      [...keys]
        .sort(compare)
        .filter(
          (key) =>
            startsWith(key, prefix) &&
            (!start ||
              (start.inclusive
                ? compare(key, start.key) >= 0
                : compare(key, start.key) > 0 && !startsWith(key, start.key))) &&
            (!end ||
              (end.inclusive
                ? compare(key, end.key) <= 0 || startsWith(key, end.key)
                : compare(key, end.key) < 0)),
        );
    const ranges: Range[] = [
      { prefix: ["i"] },
      { prefix: ["i"], start: { key: ["i", "b"], inclusive: true } },
      { prefix: ["i"], start: { key: ["i", "b"], inclusive: false } },
      { prefix: ["i"], end: { key: ["i", "b"], inclusive: true } },
      { prefix: ["i"], end: { key: ["i", "b"], inclusive: false } },
      {
        prefix: ["i"],
        start: { key: ["i", "a"], inclusive: false },
        end: { key: ["i", "c"], inclusive: false },
      },
      {
        prefix: ["i"],
        start: { key: ["h"], inclusive: true },
        end: { key: ["z"], inclusive: true },
      },
      {
        prefix: ["i"],
        start: { key: ["i", "c"], inclusive: true },
        end: { key: ["i", "a"], inclusive: true },
      },
    ];
    await storage.read(async (tx) => {
      for (const range of ranges) {
        for (const reverse of [false, true]) {
          const expected = reverse ? model(range).reverse() : model(range);
          for (const limit of [1, 2, 5, 20]) {
            const seen: Key[] = [];
            let after: Key | undefined;
            for (;;) {
              const page = await tx.scan(range, { limit, after, reverse });
              expect(page.items.length).toBeLessThanOrEqual(limit);
              seen.push(...page.items.map(({ key }) => key));
              // hasMore is exact: no trailing empty page.
              expect(page.hasMore).toBe(seen.length < expected.length);
              if (!page.hasMore) break;
              after = seen.at(-1);
            }
            expect([range, reverse, limit, seen]).toEqual([range, reverse, limit, expected]);
          }
        }
      }
    });
  });

  test(`${backend}: captures inputs, detaches outputs, preserves missing/null and bulk order`, async () => {
    const storage = await open(factory);
    await storage.write(async (tx) => {
      const key = ["original"];
      const value = { nested: [1, 2] };
      const entries: Entry[] = [
        { key, value },
        { key: ["null"], value: null },
      ];
      const writing = tx.putMany(entries);
      key[0] = "mutated";
      value.nested[0] = 9;
      entries.length = 0;
      await writing;
      const requested = [["original"], ["null"], ["missing"], ["original"]];
      const reading = tx.getMany(requested);
      requested[0]![0] = "missing";
      const result = await reading;
      expect(result).toEqual([{ nested: [1, 2] }, null, undefined, { nested: [1, 2] }]);
      (result[0] as { nested: number[] }).nested[0] = 99;
      expect(await tx.get(["original"])).toEqual({ nested: [1, 2] });
      expect(await tx.get(["mutated"])).toBeUndefined();
      await tx.putMany([
        { key: ["duplicate"], value: 1 },
        { key: ["duplicate"], value: 2 },
      ]);
      expect(await tx.get(["duplicate"])).toBe(2);
      await tx.removeMany([["duplicate"], ["missing"], ["duplicate"]]);
      expect(await tx.get(["duplicate"])).toBeUndefined();
    });
  });

  test(`${backend}: rolls back callbacks, caught validation errors and overwritten/deleted keys`, async () => {
    const storage = await open(factory);
    await storage.write((tx) => tx.putMany([{ key: ["saved"], value: "before" }]));
    await expect(
      storage.write(async (tx) => {
        await tx.putMany([
          { key: ["saved"], value: "changed" },
          { key: ["new"], value: true },
        ]);
        await tx.removeMany([["saved"]]);
        throw new Error("cancel");
      }),
    ).rejects.toThrow("cancel");
    await expect(
      storage.write(async (tx) => {
        await tx.putMany([{ key: ["new"], value: true }]);
        await tx.get([NaN]).catch(() => {});
      }),
    ).rejects.toThrow("safe integers");
    await expect(
      storage.write(async (tx) => {
        await tx.putMany([{ key: ["saved"], value: "changed" }]);
        await tx.putMany([{ key: ["invalid"], value: NaN }]).catch(() => {});
      }),
    ).rejects.toThrow();
    expect(await storage.read((tx) => tx.scan({ prefix: [] }, { limit: 10 }))).toEqual({
      items: [{ key: ["saved"], value: "before" }],
      hasMore: false,
    });
  });

  test(`${backend}: drains queued calls and expires transaction handles`, async () => {
    const storage = await open(factory);
    const handle = await storage.write((tx) => {
      void tx.putMany([{ key: ["a"], value: 1 }]);
      void tx.putMany([{ key: ["a"], value: 2 }]);
      return tx;
    });
    expect(await storage.read((tx) => tx.get(["a"]))).toBe(2);
    await expect(handle.get(["a"])).rejects.toThrow("callback has finished");
    await expect(handle.putMany([{ key: ["late"], value: true }])).rejects.toThrow(
      "callback has finished",
    );
    await expect(
      storage.read((tx) => (tx as StorageWriter).putMany([{ key: ["late"], value: true }])),
    ).rejects.toThrow("Read-only");
    expect(await storage.read((tx) => tx.get(["late"]))).toBeUndefined();
  });

  test(`${backend}: read snapshots and queued writes remain isolated`, async () => {
    const storage = await open(factory);
    await storage.write((tx) =>
      tx.putMany([
        { key: ["a"], value: "before" },
        { key: ["b"], value: "before" },
      ]),
    );
    let writing!: Promise<void>;
    await storage.read(async (tx) => {
      expect(await tx.get(["a"])).toBe("before");
      writing = storage.write((writer) =>
        writer.putMany([
          { key: ["a"], value: "after" },
          { key: ["b"], value: "after" },
        ]),
      );
      const first = await tx.scan({ prefix: [] }, { limit: 1 });
      const second = await tx.scan({ prefix: [] }, { limit: 1, after: first.items[0]!.key });
      expect(second.items[0]!.value).toBe("before");
      expect(await tx.get(["a"])).toBe("before");
    });
    await writing;
    expect(await storage.read((tx) => tx.getMany([["a"], ["b"]]))).toEqual(["after", "after"]);
  });

  test(`${backend}: validates limits and close drains accepted work`, async () => {
    const storage = await open(factory);
    for (const limit of [0, -1, 1.5, Infinity, NaN]) {
      await expect(storage.read((tx) => tx.scan({ prefix: [] }, { limit }))).rejects.toThrow(
        "positive safe integer",
      );
    }
    const first = storage.write((tx) => tx.putMany([{ key: ["done"], value: true }]));
    const queued = storage.read((tx) => tx.get(["done"]));
    const closing = storage.close();
    await expect(storage.read((tx) => tx.get(["done"]))).rejects.toThrow("closed");
    await first;
    expect(await queued).toBe(true);
    await closing;
    await storage.close();
  });
}

test("IndexedDB scans never open a value cursor", async () => {
  const storage = await open(factories.indexeddb);
  await storage.write((tx) => tx.putMany([{ key: ["a"], value: "large".repeat(1000) }]));
  const spy = vi.spyOn(IDBObjectStore.prototype, "openCursor").mockImplementation(() => {
    throw new Error("Value cursor opened");
  });
  try {
    expect(await storage.read((tx) => tx.scan({ prefix: [] }, { limit: 1 }))).toEqual({
      items: [{ key: ["a"], value: "large".repeat(1000) }],
      hasMore: false,
    });
  } finally {
    spy.mockRestore();
  }
});

test("memory adapters own independent stores", async () => {
  const first = await open(factories.memory);
  const second = await open(factories.memory);
  await first.write((tx) => tx.putMany([{ key: ["a"], value: 1 }]));
  expect(await second.read((tx) => tx.get(["a"]))).toBeUndefined();
});
