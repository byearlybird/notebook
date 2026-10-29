import { describe, expect, test } from "vite-plus/test";
import type { Database } from "@byearlybird/sqlite";
import type { StorageDescriptor } from "./storage";

/**
 * What the engine needs from any `StorageDescriptor`, as tests: call it from a test file with each
 * descriptor to check. Every check opens fresh handles and closes them, and deletes the storage
 * first and last, so the descriptor must reach storage this test run may empty.
 */
export function testStorage(label: string, descriptor: StorageDescriptor): void {
  describe(`${label} storage`, () => {
    /** Runs `check` on handles opened on emptied storage, closing them and emptying it after. */
    const withHandles = async (count: number, check: (...handles: Database[]) => Promise<void>) => {
      await descriptor.delete();
      const handles: Database[] = [];
      try {
        for (let i = 0; i < count; i++) handles.push(await descriptor.open());
        await check(...handles);
      } finally {
        for (const handle of handles) await handle.close();
        await descriptor.delete();
      }
    };
    const createTable = (db: Database) =>
      db.exec("CREATE TABLE IF NOT EXISTS conformance (key TEXT PRIMARY KEY, value ANY)");
    const values = async (db: Database) =>
      (await db.exec("SELECT key, value FROM conformance ORDER BY key")).map(
        ({ key, value }) => [key, value] as const,
      );

    test("a transaction commits its statements together", async () => {
      await withHandles(1, async (db) => {
        await createTable(db);
        await db.transaction(async (tx) => {
          await tx.exec("INSERT INTO conformance VALUES ('a', 1)");
          await tx.exec("INSERT INTO conformance VALUES ('b', 2)");
        });
        expect(await values(db)).toEqual([
          ["a", 1],
          ["b", 2],
        ]);
      });
    });

    test("a transaction that throws changes nothing", async () => {
      await withHandles(1, async (db) => {
        await createTable(db);
        const failure = new Error("Rolled back");
        await expect(
          db.transaction(async (tx) => {
            await tx.exec("INSERT INTO conformance VALUES ('a', 1)");
            throw failure;
          }),
        ).rejects.toBe(failure);
        expect(await values(db)).toEqual([]);
      });
    });

    test("transactions run one at a time, in the order begun", async () => {
      await withHandles(1, async (db) => {
        await createTable(db);
        const order: string[] = [];
        const run = (name: string) =>
          db.transaction(async (tx) => {
            order.push(`${name} begins`);
            await tx.exec("INSERT INTO conformance VALUES (?, 0)", [name]);
            order.push(`${name} ends`);
          });
        await Promise.all([run("a"), run("b")]);
        expect(order).toEqual(["a begins", "a ends", "b begins", "b ends"]);
      });
    });

    test("values of every type round-trip", async () => {
      await withHandles(1, async (db) => {
        await createTable(db);
        const stored = [
          ["blob", new Uint8Array([0, 1, 255])],
          ["integer", 2 ** 53 + 2],
          ["large", 2n ** 60n],
          ["null", null],
          ["real", 1.5],
          ["text", "é😀"],
        ] as const;
        for (const [key, value] of stored)
          await db.exec("INSERT INTO conformance VALUES (?, ?)", [key, value]);
        // Integers beyond safe ones come back as bigints.
        expect(await values(db)).toEqual(
          stored.map(([key, value]) => [key, key === "integer" ? BigInt(value as number) : value]),
        );
      });
    });

    test("unicode_lower lowers beyond ASCII", async () => {
      await withHandles(1, async (db) => {
        expect(await db.exec("SELECT unicode_lower('ÉCOLE Straße') AS lower")).toEqual([
          { lower: "école straße" },
        ]);
      });
    });

    test("handles that share data name it with sharedName", async () => {
      await withHandles(2, async (first, second) => {
        await createTable(first);
        await first.exec("INSERT INTO conformance VALUES ('a', 1)");
        await createTable(second);
        // Other handles learn of changes only through announcements under that name.
        const shared = (await values(second)).length > 0;
        expect(Boolean(descriptor.sharedName)).toBe(shared);
      });
    });

    test("delete empties the storage, for handles already open too", async () => {
      await withHandles(1, async (db) => {
        await createTable(db);
        await db.exec("INSERT INTO conformance VALUES ('a', 1)");
        await descriptor.delete();
        const reopened = await descriptor.open();
        try {
          await createTable(reopened);
          expect(await values(reopened)).toEqual([]);
          // A handle that shares the storage sees it emptied; one that never shared keeps its own.
          if (descriptor.sharedName !== undefined) {
            await createTable(db);
            expect(await values(db)).toEqual([]);
          }
        } finally {
          await reopened.close();
        }
      });
    });
  });
}
