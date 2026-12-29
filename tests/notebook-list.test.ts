import { beforeEach, expect, test } from "bun:test";
import { newNotebookID, shownNotebook } from "../src/libs/notebooks/notebook-list";
import type { HomeHandle } from "../src/libs/notebooks/notebook-list";
import { createTestClient } from "./testing";

let home: HomeHandle;

beforeEach(() => {
  home = createTestClient().client.open("home");
});

const names = async () => (await home.query.notebooks()).map(({ name }) => name);

test("notebooks are listed by name, and renaming one moves it", async () => {
  const journal = newNotebookID();
  await home.mutate.addNotebook(newNotebookID(), "Work");
  await home.mutate.addNotebook(journal, "Journal");
  await home.mutate.addNotebook(newNotebookID(), "Recipes");
  expect(await names()).toEqual(["Journal", "Recipes", "Work"]);

  await home.mutate.renameNotebook(journal, "Studies");

  expect(await names()).toEqual(["Recipes", "Studies", "Work"]);
});

test("the starter is listed when it's renamed, and listing it again keeps that name", async () => {
  const starter = { id: newNotebookID(), name: "Notebook" };
  expect(await names()).toEqual([]);

  await home.mutate.renameNotebook(starter.id, "Personal");
  await home.mutate.listStarter(starter);

  expect(await names()).toEqual(["Personal"]);
});

test("a deleted notebook leaves the list for good, and the last one stays", async () => {
  const work = newNotebookID();
  const starter = { id: newNotebookID(), name: "Notebook" };
  await home.mutate.addNotebook(work, "Work");
  await home.mutate.listStarter(starter);

  await home.mutate.deleteNotebook(starter.id);
  await home.mutate.listStarter(starter);

  expect(await names()).toEqual(["Work"]);
  expect(await home.query.deletedNotebooks()).toEqual([starter.id]);
  await expect(home.mutate.deleteNotebook(work)).rejects.toThrow("last notebook");
});

test("the notebook shown is the one opened last while it is listed, or else the first", async () => {
  const work = newNotebookID();
  await home.mutate.addNotebook(work, "Work");
  await home.mutate.addNotebook(newNotebookID(), "Journal");
  const listed = await home.query.notebooks();

  expect(shownNotebook(listed, work)?.name).toBe("Work");
  expect(shownNotebook(listed, newNotebookID())?.name).toBe("Journal");
  expect(shownNotebook(listed, null)?.name).toBe("Journal");
});
