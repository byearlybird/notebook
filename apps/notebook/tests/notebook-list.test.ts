import { newDatabaseID } from "@byearlybird/starling-protocol/ids";
import { createClientInMemory } from "@starlingdb/worker/memory";
import { beforeEach, expect, test } from "vite-plus/test";
import { databases } from "../src/db";
import { FIRST_NOTEBOOK, shownNotebook } from "../src/notebooks/notebook-list";
import type { HomeHandle } from "../src/notebooks/notebook-list";

let home: HomeHandle;

beforeEach(() => {
  const client = createClientInMemory(databases, {
    device: "test",
    open: { home: () => ({ file: "home.starling" }), notebook: () => ({ file: "n.starling" }) },
  });
  home = client.open("home");
});

const names = async () => (await home.query.notebooks()).map(({ name }) => name);

test("an empty home lists the first notebook, which every account had before it had several", async () => {
  expect(await home.query.notebooks()).toEqual([{ id: FIRST_NOTEBOOK, name: "Notebook" }]);
  expect(await home.query.isEmpty()).toBe(true);
});

test("notebooks are listed by name, and renaming one moves it", async () => {
  await home.mutate.addNotebook(newDatabaseID(), "Work");
  await home.mutate.addNotebook(newDatabaseID(), "Recipes");
  expect(await names()).toEqual(["Notebook", "Recipes", "Work"]);

  await home.mutate.renameNotebook(FIRST_NOTEBOOK, "Personal");

  expect(await names()).toEqual(["Personal", "Recipes", "Work"]);
});

test("a deleted notebook leaves the list and is named among the deleted, and the last one stays", async () => {
  const work = newDatabaseID();
  await home.mutate.addNotebook(work, "Work");

  await home.mutate.deleteNotebook(FIRST_NOTEBOOK);

  expect(await names()).toEqual(["Work"]);
  expect(await home.query.deletedNotebooks()).toEqual([FIRST_NOTEBOOK]);
  await expect(home.mutate.deleteNotebook(work)).rejects.toThrow("last notebook");
});

test("the notebook shown is the one opened last while it is listed, or else the first", async () => {
  const work = newDatabaseID();
  await home.mutate.addNotebook(work, "Work");
  const listed = await home.query.notebooks();

  expect(shownNotebook(listed, work)?.name).toBe("Work");
  expect(shownNotebook(listed, newDatabaseID())?.name).toBe("Notebook");
});
