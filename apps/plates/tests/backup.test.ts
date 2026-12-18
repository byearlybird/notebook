import { createClientInMemory } from "@starlingdb/worker/memory";
import { orThrow } from "@studio/utils";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { backUpPlates, parsePlatesBackup } from "../src/backup/backup";
import type { PlatesBackup } from "../src/backup/backup";
import { databases } from "../src/db";
import type { PlatesDb } from "../src/db";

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

async function backupThroughFile(from: PlatesDb): Promise<PlatesBackup> {
  const { backup } = backUpPlates(await from.query.meals());
  return orThrow(parsePlatesBackup(JSON.parse(JSON.stringify(backup))), "Meals backup");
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

async function contents(of: PlatesDb) {
  const meals = await of.query.meals();
  return meals
    .map(({ id: _id, ...meal }) => ({ ...meal, icon: meal.icon ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

test("a backup restores into another device as it was", async () => {
  await writeSample();
  const backup = await backupThroughFile(db);

  const other = openTestPlates();
  try {
    await other.db.mutate.restoreMeals(backup.meals);
    expect(await contents(other.db)).toEqual(await contents(db));
  } finally {
    await other.close();
  }
});

test("a restore leaves the meals as the backup had them, whatever changed since", async () => {
  await writeSample();
  const backup = await backupThroughFile(db);
  const before = await contents(db);
  const [salmon] = (await db.query.meals()).filter((meal) => meal.name === "Salmon");
  await db.mutate.remove(salmon!.id);
  await db.mutate.add({ kind: "snack", name: "Crisps", health: 2, icon: null });

  await db.mutate.restoreMeals(backup.meals);
  expect(await contents(db)).toEqual(before);

  await db.mutate.restoreMeals(backup.meals);
  expect(await contents(db)).toEqual(before);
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

test("a stored meal that wouldn't restore is left out of the backup", async () => {
  await writeSample();
  await db.mutate.add({ kind: "snack", name: "Broken", health: 9, icon: null });

  const { backup, skipped } = backUpPlates(await db.query.meals());
  expect(backup.meals.map((meal) => meal.name).sort()).toEqual(["Apple", "Salmon"]);
  expect(skipped).toHaveLength(1);
});

test("deleting all data deletes every meal, and a backup brings them back", async () => {
  await writeSample();
  const before = await contents(db);
  const backup = await backupThroughFile(db);

  await db.mutate.removeAll();
  expect(await db.query.meals()).toEqual([]);

  await db.mutate.restoreMeals(backup.meals);
  expect(await contents(db)).toEqual(before);
});
