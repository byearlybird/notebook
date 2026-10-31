import { absurd } from "@studio/utils";
import type { Project, ProjectID } from "../projects/project";
import { projectOf } from "../tasks/task";
import type { Task } from "../tasks/task";

/**
 * A list of tasks the sidebar opens: every task, the Inbox (tasks in no
 * project), or one project's.
 */
export type TaskList =
  | { readonly kind: "all" }
  | { readonly kind: "inbox" }
  | { readonly kind: "project"; readonly projectId: ProjectID };

/** The tasks `list` shows. */
export function tasksIn(
  list: TaskList,
  tasks: readonly Task[],
  projects: readonly Project[],
): Task[] {
  switch (list.kind) {
    case "all":
      return [...tasks];
    case "inbox":
      return tasks.filter((task) => projectOf(task, projects) === null);
    case "project":
      return tasks.filter((task) => task.projectId === list.projectId);
    default:
      return absurd(list);
  }
}

/** How many tasks each list holds, as the sidebar shows them. */
export type ListCounts = {
  readonly all: number;
  readonly inbox: number;
  /** Every project in `projects`, including those with none. */
  readonly byProject: ReadonlyMap<ProjectID, number>;
};

/**
 * Folds counts of tasks by `projectId`, as `countBy` returns them, into every
 * list. Tasks naming a project that is gone count in the Inbox, where `tasksIn`
 * shows them.
 */
export function countByList(
  byProjectId: ReadonlyMap<ProjectID | null, number>,
  projects: readonly Project[],
): ListCounts {
  const byProject = new Map(projects.map((project) => [project.id, 0]));
  let all = 0;
  let inbox = 0;
  for (const [projectId, count] of byProjectId) {
    all += count;
    const inProject = projectId === null ? undefined : byProject.get(projectId);
    if (projectId === null || inProject === undefined) inbox += count;
    else byProject.set(projectId, inProject + count);
  }
  return { all, inbox, byProject };
}

/** A list as its screen shows it: its name, and the project when it is one. */
export type ResolvedList = { readonly name: string; readonly project: Project | null };

/** The list's name and project, or null for a project that is gone. */
export function resolveList(list: TaskList, projects: readonly Project[]): ResolvedList | null {
  switch (list.kind) {
    case "all":
      return { name: "All tasks", project: null };
    case "inbox":
      return { name: "Inbox", project: null };
    case "project": {
      const project = projects.find((candidate) => candidate.id === list.projectId);
      return project ? { name: project.name, project } : null;
    }
    default:
      return absurd(list);
  }
}

/** Where `list` lives, which is also where a screen opened from it goes back to on a cold launch. */
export function listHref(list: TaskList): string {
  switch (list.kind) {
    case "all":
      return "/all";
    case "inbox":
      return "/inbox";
    case "project":
      return `/projects/${list.projectId}`;
    default:
      return absurd(list);
  }
}

/** The list a task is filed in: its project's, or the Inbox. */
export function homeListOf(task: Task, projects: readonly Project[]): TaskList {
  const project = projectOf(task, projects);
  return project ? { kind: "project", projectId: project.id } : { kind: "inbox" };
}

/** The project a task made in `list` goes into: the list's own, or none. */
export function projectForNewTask(list: TaskList): ProjectID | null {
  return list.kind === "project" ? list.projectId : null;
}
