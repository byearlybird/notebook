import { createClient } from "@byearlybird/starling-client/worker";
import { memoryWorker } from "@byearlybird/starling-client/worker/memory";
import { beforeEach, expect, test } from "bun:test";
import { databases } from "../src/db";
import { FIRST_NOTEBOOK, newNotebookID, shownNotebook } from "../src/notebooks/notebook-list";
import type { HomeHandle } from "../src/notebooks/notebook-list";

let home: HomeHandle;

beforeEach(() => {
  const listOnly = { home: databases.home };
  const client = createClient(listOnly, {
    worker: () => memoryWorker(listOnly),
    open: { home: () => ({ file: "home.starling" }) },
  });
  home = client.open("home");
});

const names = async () => (await home.query.notebooks()).map(({ name }) => name);

test("an empty home lists the first notebook, which every account had before it had several", async () => {
  expect(await home.query.notebooks()).toEqual([{ id: FIRST_NOTEBOOK, name: "Notebook" }]);
});

test("notebooks are listed by name, and renaming one moves it", async () => {
  await home.mutate.addNotebook(newNotebookID(), "Work");
  await home.mutate.addNotebook(newNotebookID(), "Recipes");
  expect(await names()).toEqual(["Notebook", "Recipes", "Work"]);

  await home.mutate.renameNotebook(FIRST_NOTEBOOK, "Personal");

  expect(await names()).toEqual(["Personal", "Recipes", "Work"]);
});

test("a deleted notebook leaves the list and is named among the deleted, and the last one stays", async () => {
  const work = newNotebookID();
  await home.mutate.addNotebook(work, "Work");

  await home.mutate.deleteNotebook(FIRST_NOTEBOOK);

  expect(await names()).toEqual(["Work"]);
  expect(await home.query.deletedNotebooks()).toEqual([FIRST_NOTEBOOK]);
  await expect(home.mutate.deleteNotebook(work)).rejects.toThrow("last notebook");
});

test("the notebook shown is the one opened last while it is listed, or else the first", async () => {
  const work = newNotebookID();
  await home.mutate.addNotebook(work, "Work");
  const listed = await home.query.notebooks();

  expect(shownNotebook(listed, work)?.name).toBe("Work");
  expect(shownNotebook(listed, newNotebookID())?.name).toBe("Notebook");
});
