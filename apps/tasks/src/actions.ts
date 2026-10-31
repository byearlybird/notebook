import type { TasksSpace } from "./db";
import type { ProjectID } from "./projects/project";
import type { TaskID } from "./tasks/task";

/**
 * Deletes a project and moves its tasks to the Inbox, so deleting a project
 * never deletes work. A task filed in it on another device before this syncs
 * shows in the Inbox too (`projectOf`).
 */
export function deleteProject(space: TasksSpace, projectId: ProjectID): Promise<void> {
  return space.transaction(async (tx) => {
    for (const task of await tx.query("tasks", { where: { projectId } })) {
      await tx.update("tasks", task.id, { projectId: null });
    }
    await tx.delete("projects", projectId);
  });
}

/**
 * Deletes a task and its comments together. A comment added on another device
 * before this syncs outlives the task, which is harmless: comments are read
 * only from their task's page, so nothing shows it.
 */
export function deleteTask(space: TasksSpace, taskId: TaskID): Promise<void> {
  return space.transaction(async (tx) => {
    for (const comment of await tx.query("comments", { where: { taskId } })) {
      await tx.delete("comments", comment.id);
    }
    await tx.delete("tasks", taskId);
  });
}
