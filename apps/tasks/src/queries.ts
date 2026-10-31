import { useClient } from "@byearlybird/starling-react";
import { useLiveQuery } from "@studio/app";
import type { Comment } from "./comments/comment";
import type { TasksClient, TasksSpace } from "./db";
import { sortProjects } from "./projects/project";
import type { Project } from "./projects/project";
import { countByList } from "./lists/task-list";
import type { ListCounts } from "./lists/task-list";
import { isOpen, STATUSES } from "./tasks/task";
import { tagsInUse } from "./tasks/tags";
import type { Task, TaskID } from "./tasks/task";

/** The app's data, from the ClientProvider that main.tsx opens. */
export function useTasksSpace(): TasksSpace {
  return useClient<TasksClient>().space;
}

/** Every project, by name, and every task, kept current; undefined while it loads. */
export function useEverything(): { projects: Project[]; tasks: Task[] } | undefined {
  return useLiveQuery(
    useTasksSpace(),
    async (tx) => ({
      projects: sortProjects(await tx.query("projects")),
      tasks: await tx.query("tasks"),
    }),
    [],
  );
}

const openTasks = STATUSES.filter(isOpen).map((status) => ({ status }));

/**
 * Every project, by name, and how many open tasks each list holds, kept
 * current; undefined while it loads. Tasks are counted in the database, so
 * none are read out of it.
 */
export function useOpenCounts(): { projects: Project[]; openCounts: ListCounts } | undefined {
  return useLiveQuery(
    useTasksSpace(),
    async (tx) => {
      const projects = sortProjects(await tx.query("projects"));
      const byProjectId = await tx.countBy("tasks", "projectId", { where: openTasks });
      return { projects, openCounts: countByList(byProjectId, projects) };
    },
    [],
  );
}

/**
 * One task with every project, kept current; undefined while it loads, and
 * null once the task is gone, such as after a delete on another device.
 */
export function useTask(id: TaskID): { task: Task; projects: Project[] } | null | undefined {
  return useLiveQuery(
    useTasksSpace(),
    async (tx) => {
      const task = await tx.get("tasks", id);
      if (!task) return null;
      return { task, projects: sortProjects(await tx.query("projects")) };
    },
    [id],
  );
}

/** A task's comments, oldest first, kept current; undefined while they load. */
export function useComments(taskId: TaskID): Comment[] | undefined {
  return useLiveQuery(
    useTasksSpace(),
    (tx) => tx.query("comments", { where: { taskId }, orderBy: { field: "createdAt" } }),
    [taskId],
  );
}

/** Every tag on any task, once each, alphabetically, kept current; undefined while it loads. */
export function useTagsInUse(): string[] | undefined {
  return useLiveQuery(useTasksSpace(), async (tx) => tagsInUse(await tx.query("tasks")), []);
}
