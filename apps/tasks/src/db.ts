import { collection, openClient, sqliteStorage } from "@byearlybird/starling-client";
import type { Client, Space } from "@byearlybird/starling-client";
import type { AppIdentity } from "@studio/app";
import { commentSchema } from "./comments/comment";
import { projectSchema } from "./projects/project";
import { taskSchema } from "./tasks/task";

/**
 * The app's collections. Projects and tasks are read whole and sorted and
 * filtered in memory, as a person's own tracker stays small; comments are read
 * per task.
 */
export const collections = {
  projects: collection({ schema: projectSchema, key: "id" }),
  tasks: collection({ schema: taskSchema, key: "id" }),
  comments: collection({ schema: commentSchema, key: "id" }),
};

export type TasksSpace = Space<typeof collections>;
export type TasksClient = Client<typeof collections>;

export const TASKS_APP: AppIdentity = { name: "Tasks", data: "projects and tasks" };

/** Opens the projects and tasks on this device, which sync once the user signs in and unlocks them. */
export function openTasks(): Promise<TasksClient> {
  // A new file since sync moved to the record store, so devices start empty; the log-era
  // `tasks.sqlite3` is left as it was (docs/decisions/record-store.md).
  return openClient({
    name: "tasks",
    collections,
    storage: sqliteStorage({ name: "tasks-records" }),
  });
}
