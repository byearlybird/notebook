import { createClientInMemory } from "@starlingdb/worker/memory";
import { orThrow } from "@studio/utils";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { exportPlates, parsePlatesBackup } from "../src/backup/backup";
import type { PlatesBackup } from "../src/backup/backup";
import { databases } from "../src/db";
import type { PlatesDb } from "../src/db";

/** A device's database, in memory, running the mutators the app runs. */
function openTestPlates() {
  const client = createClientInMemory(databases, {
    device: crypto.randomUUID(),
    open: { plates: () => ({ file: "plates.starling" }) },
  });
  return { db: client.open("plates"), close: () => client.close() };
}

let device: ReturnType<typeof openTestPlates>;
let db: PlatesDb;

beforeEach(() => {
  device = openTestPlates();
  db = device.db;
});

afterEach(() => device.close());

/** An export as a file would carry it: written as JSON, read back and parsed. */
async function exportThroughFile(from: PlatesDb): Promise<PlatesBackup> {
  const { backup } = exportPlates(await from.query.meals());
  return orThrow(parsePlatesBackup(JSON.parse(JSON.stringify(backup))), "Exported meals");
}

async function writeSample(): Promise<void> {
  await db.mutate.add({
    kind: "meal",
    name: "Salmon",
    fullness: 7,
    health: 5,
    eatenAt: "2026-11-01T19:00:00.000Z",
    icon: "fish",
  });
  await db.mutate.add({ kind: "snack", name: "Apple", health: 4, icon: null });
}

/** What the meals say, without the IDs an import may replace. */
async function contents(of: PlatesDb) {
  const meals = await of.query.meals();
  return meals
    .map(({ id: _id, ...meal }) => ({ ...meal, icon: meal.icon ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

test("an export imports into another device as it was", async () => {
  await writeSample();
  const backup = await exportThroughFile(db);

  const other = openTestPlates();
  try {
    expect(await other.db.mutate.importMeals(backup.meals)).toBe(2);
    expect(await contents(other.db)).toEqual(await contents(db));
  } finally {
    await other.close();
  }
});

test("importing what's already here adds nothing", async () => {
  await writeSample();
  const backup = await exportThroughFile(db);

  expect(await db.mutate.importMeals(backup.meals)).toBe(0);
  expect(await db.query.meals()).toHaveLength(2);
});

test("a meal deleted since the export comes back, each time it is deleted and imported again", async () => {
  await writeSample();
  const backup = await exportThroughFile(db);
  const [salmon] = (await db.query.meals()).filter((meal) => meal.name === "Salmon");
  await db.mutate.remove(salmon!.id);

  expect(await db.mutate.importMeals(backup.meals)).toBe(1);
  expect((await contents(db)).map((meal) => meal.name)).toEqual(["Apple", "Salmon"]);

  const [restored] = (await db.query.meals()).filter((meal) => meal.name === "Salmon");
  await db.mutate.remove(restored!.id);
  expect(await db.mutate.importMeals(backup.meals)).toBe(1);
  expect((await contents(db)).map((meal) => meal.name)).toEqual(["Apple", "Salmon"]);
  expect(await db.mutate.importMeals(backup.meals)).toBe(0);
});

test("a file with a rating off the scale is refused whole", () => {
  const file = {
    format: "plates",
    version: 1,
    meals: [
      { id: "a", kind: "snack", name: "Apple", health: 4, eatenAt: "2026-11-01T08:00:00Z" },
      {
        id: "b",
        kind: "meal",
        name: "Soup",
        health: 4,
        fullness: 11,
        eatenAt: "2026-11-01T12:00:00Z",
      },
    ],
  };
  expect(parsePlatesBackup(file).ok).toBe(false);
});

test("a stored meal that wouldn't import is left out of the export", async () => {
  await writeSample();
  await db.mutate.add({ kind: "snack", name: "Broken", health: 9, icon: null });

  const { backup, skipped } = exportPlates(await db.query.meals());
  expect(backup.meals.map((meal) => meal.name).sort()).toEqual(["Apple", "Salmon"]);
  expect(skipped).toHaveLength(1);
});

test("deleting all data deletes every meal, and an export brings them back", async () => {
  await writeSample();
  const backup = await exportThroughFile(db);

  await db.mutate.removeAll();
  expect(await db.query.meals()).toEqual([]);

  expect(await db.mutate.importMeals(backup.meals)).toBe(2);

  await db.mutate.removeAll();
  expect(await db.mutate.importMeals(backup.meals)).toBe(2);
  expect(await db.query.meals()).toHaveLength(2);
});
