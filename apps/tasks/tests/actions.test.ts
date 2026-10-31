import { httpRelay } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { expect, test } from "vite-plus/test";
import { deleteProject, deleteTask } from "../src/actions";
import { collections } from "../src/db";

/** A fresh space in memory that never syncs. */
const openTestSpace = () =>
  openSpace({
    storage: memoryStorage(),
    relay: httpRelay({ url: "http://localhost/relay/" }),
    collections,
  });

test("deleting a project moves its tasks to the Inbox and leaves other projects' alone", async () => {
  const space = await openTestSpace();
  const kitchen = await space.insert("projects", { name: "Kitchen" });
  const garden = await space.insert("projects", { name: "Garden" });
  const tiles = await space.insert("tasks", { title: "Pick tiles", projectId: kitchen.id });
  const beds = await space.insert("tasks", { title: "Build beds", projectId: garden.id });

  await deleteProject(space, kitchen.id);

  expect(await space.get("projects", kitchen.id)).toBeUndefined();
  expect((await space.get("tasks", tiles.id))?.projectId).toBeNull();
  expect((await space.get("tasks", beds.id))?.projectId).toBe(garden.id);
  await space.close();
});

test("deleting a task deletes its comments and no one else's", async () => {
  const space = await openTestSpace();
  const tiles = await space.insert("tasks", { title: "Pick tiles" });
  const beds = await space.insert("tasks", { title: "Build beds" });
  await space.insert("comments", { taskId: tiles.id, body: "Matte, not gloss." });
  const kept = await space.insert("comments", { taskId: beds.id, body: "Cedar." });

  await deleteTask(space, tiles.id);

  expect(await space.get("tasks", tiles.id)).toBeUndefined();
  expect(await space.query("comments")).toEqual([kept]);
  await space.close();
});
