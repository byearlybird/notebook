import { memoryStorage, openSpace, unusedRelay } from "@byearlybird/starling-client/testing";
import type { TestSpace } from "@byearlybird/starling-client/testing";
import { orThrow } from "@studio/utils";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import {
  deleteAllMeals,
  exportPlates,
  importPlates,
  parsePlatesBackup,
} from "../src/backup/backup";
import type { PlatesBackup } from "../src/backup/backup";
import { collections } from "../src/db";
import type { PlatesSpace } from "../src/db";

let space: TestSpace<typeof collections>;

const openTestPlates = () =>
  openSpace({ storage: memoryStorage(), relay: unusedRelay, collections });

beforeEach(async () => {
  space = await openTestPlates();
});

afterEach(() => space.close());

/** An export as a file would carry it: written as JSON, read back and parsed. */
async function exportThroughFile(from: PlatesSpace): Promise<PlatesBackup> {
  const { backup } = await exportPlates(from);
  return orThrow(parsePlatesBackup(JSON.parse(JSON.stringify(backup))), "Exported meals");
}

async function writeSample(): Promise<void> {
  await space.insert("meals", {
    kind: "meal",
    name: "Salmon",
    fullness: 7,
    health: 5,
    eatenAt: "2026-11-01T19:00:00.000Z",
    icon: "fish",
  });
  await space.insert("meals", { kind: "snack", name: "Apple", health: 4, icon: null });
}

/** What the meals say, without the IDs an import may replace. */
async function contents(of: PlatesSpace) {
  const meals = await of.query("meals");
  return meals
    .map(({ id: _id, ...meal }) => ({ ...meal, icon: meal.icon ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

test("an export imports into another device as it was", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);

  const other = await openTestPlates();
  try {
    expect(await importPlates(other, backup)).toBe(2);
    expect(await contents(other)).toEqual(await contents(space));
  } finally {
    await other.close();
  }
});

test("importing what's already here adds nothing", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);

  expect(await importPlates(space, backup)).toBe(0);
  expect(await space.query("meals")).toHaveLength(2);
});

test("a meal deleted since the export comes back, each time it is deleted and imported again", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);
  const [salmon] = (await space.query("meals")).filter((meal) => meal.name === "Salmon");
  await space.delete("meals", salmon!.id);

  expect(await importPlates(space, backup)).toBe(1);
  expect((await contents(space)).map((meal) => meal.name)).toEqual(["Apple", "Salmon"]);

  const [restored] = (await space.query("meals")).filter((meal) => meal.name === "Salmon");
  await space.delete("meals", restored!.id);
  expect(await importPlates(space, backup)).toBe(1);
  expect((await contents(space)).map((meal) => meal.name)).toEqual(["Apple", "Salmon"]);
  expect(await importPlates(space, backup)).toBe(0);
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
  await space.insert("meals", { kind: "snack", name: "Broken", health: 9, icon: null });

  const { backup, skipped } = await exportPlates(space);
  expect(backup.meals.map((meal) => meal.name).sort()).toEqual(["Apple", "Salmon"]);
  expect(skipped).toHaveLength(1);
});

test("deleting all data deletes every meal, and an export brings them back", async () => {
  await writeSample();
  const backup = await exportThroughFile(space);

  await deleteAllMeals(space);
  expect(await space.query("meals")).toEqual([]);

  expect(await importPlates(space, backup)).toBe(2);

  await deleteAllMeals(space);
  expect(await importPlates(space, backup)).toBe(2);
  expect(await space.query("meals")).toHaveLength(2);
});
