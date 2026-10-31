import {
  CheckCircleIcon,
  DotsThreeVerticalIcon,
  KanbanIcon,
  ListBulletsIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { NotFound, Page, PageHeader, save, useLeaveDetail } from "@studio/app";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  EmptyState,
  Input,
  InputDialog,
  InputGroup,
  InputIcon,
  ListRow,
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
  SegmentedControl,
  SegmentedControlItem,
} from "@studio/ui";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { deleteProject } from "../actions";
import { ProjectSheet } from "../projects/project-sheet";
import type { Project } from "../projects/project";
import { useEverything, useTasksSpace } from "../queries";
import { hasTag, tagsInUse } from "../tasks/tags";
import { StatusIcon } from "../tasks/task-icons";
import {
  displayTitle,
  groupByStatus,
  hasMeta,
  isOpen,
  matchesSearch,
  projectOf,
  STATUSES,
  statusLabel,
} from "../tasks/task";
import type { Task } from "../tasks/task";
import { TaskBoard } from "./task-board";
import { projectForNewTask, resolveList, tasksIn } from "./task-list";
import type { TaskList } from "./task-list";
import { TaskMeta } from "./task-meta";
import { getView, setView } from "./view";
import type { View } from "./view";

type Filter = "open" | "all";
type OpenDialog = "none" | "new-task" | "edit-project" | "delete-project";

/**
 * A list's tasks under their statuses, as rows or as a board, searchable, with
 * what's done hidden until asked for.
 */
export function TaskListPage({ list }: { list: TaskList }) {
  const space = useTasksSpace();
  const { leave, leaving, backButton } = useLeaveDetail("/");
  const everything = useEverything();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("open");
  const [view, setViewState] = useState<View>(getView);
  const [tag, setTag] = useState<string | null>(null);
  const [openDialog, setOpenDialog] = useState<OpenDialog>("none");
  const closeDialog = (open: boolean) => {
    if (!open) setOpenDialog("none");
  };

  if (leaving || everything === undefined) return null;
  const { projects, tasks } = everything;
  const resolved = resolveList(list, projects);
  if (resolved === null) return <NotFound />;
  const { name, project } = resolved;
  const listTasks = tasksIn(list, tasks, projects);
  const listTags = tagsInUse(listTasks);
  // The chosen tag as the list spells it now; it can leave the list, such as when its last task is retagged
  const chosenTag =
    tag === null ? null : (listTags.find((candidate) => hasTag([candidate], tag)) ?? null);
  // Once it has left, forget it, or a task tagged with it again would turn the filter back on unasked
  if (tag !== null && chosenTag === null) setTag(null);
  const statuses = filter === "all" ? STATUSES : STATUSES.filter(isOpen);
  const shown = listTasks.filter(
    (task) =>
      statuses.includes(task.status) &&
      (chosenTag === null || hasTag(task.tags, chosenTag)) &&
      matchesSearch(task, search),
  );
  const rowProjects = list.kind === "all" ? projects : undefined;

  function changeView(next: View) {
    setView(next);
    setViewState(next);
  }

  function createTask(title: string) {
    save(space.insert("tasks", { title, projectId: projectForNewTask(list) }));
  }

  function removeProject(projectId: Project["id"]) {
    leave();
    save(deleteProject(space, projectId));
  }

  return (
    <Page className={view === "board" ? "max-w-none" : undefined}>
      <PageHeader
        title={name}
        leading={backButton}
        actions={
          <>
            {project && (
              <Menu>
                <MenuTrigger
                  render={<Button intent="ghost" size="icon" aria-label="Project options" />}
                >
                  <DotsThreeVerticalIcon />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem onClick={() => setOpenDialog("edit-project")}>
                    <PencilSimpleIcon />
                    Edit project
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem intent="danger" onClick={() => setOpenDialog("delete-project")}>
                    <TrashIcon />
                    Delete project
                  </MenuItem>
                </MenuPopup>
              </Menu>
            )}
            <Button
              intent="ghost"
              size="icon"
              aria-label="New task"
              aria-haspopup="dialog"
              onClick={() => setOpenDialog("new-task")}
            >
              <PlusIcon />
            </Button>
          </>
        }
      >
        {/* The toggles drop under the search where the row is too narrow for all three */}
        <div className="flex flex-wrap items-center gap-3">
          <InputGroup className="min-w-48 flex-1">
            <InputIcon>
              <MagnifyingGlassIcon />
            </InputIcon>
            <Input
              type="search"
              aria-label="Search tasks"
              placeholder="Search tasks"
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
          </InputGroup>
          <div className="flex items-center gap-3">
            <SegmentedControl
              intent="secondary"
              aria-label="Show"
              value={filter}
              onValueChange={(value) => setFilter(value === "all" ? "all" : "open")}
            >
              <SegmentedControlItem value="open">Open</SegmentedControlItem>
              <SegmentedControlItem value="all">All</SegmentedControlItem>
            </SegmentedControl>
            <SegmentedControl
              intent="secondary"
              aria-label="View"
              value={view}
              onValueChange={(value) => changeView(value === "board" ? "board" : "list")}
            >
              <SegmentedControlItem value="list" aria-label="List">
                <ListBulletsIcon />
              </SegmentedControlItem>
              <SegmentedControlItem value="board" aria-label="Board">
                <KanbanIcon />
              </SegmentedControlItem>
            </SegmentedControl>
          </div>
        </div>
      </PageHeader>

      {project?.description && (
        <p className="whitespace-pre-line text-text-muted">{project.description}</p>
      )}

      {listTags.length > 0 && <TagFilter tags={listTags} chosen={chosenTag} onChoose={setTag} />}

      {listTasks.length === 0 ? (
        <EmptyState
          icon={ListChecksIcon}
          title="No tasks yet."
          detail="Add one with the plus button."
        />
      ) : shown.length === 0 ? (
        <NothingShown searched={search.trim() !== ""} />
      ) : view === "board" ? (
        <TaskBoard tasks={shown} projects={rowProjects} />
      ) : (
        <TaskGroups tasks={shown} projects={rowProjects} />
      )}

      <InputDialog
        open={openDialog === "new-task"}
        onOpenChange={closeDialog}
        title="New task"
        submitText="Create"
        placeholder="e.g. Book the electrician"
        onSubmit={createTask}
      />
      {project && (
        <>
          <ProjectSheet
            project={project}
            open={openDialog === "edit-project"}
            onOpenChange={closeDialog}
          />
          <DeleteProjectDialog
            project={project}
            taskCount={listTasks.length}
            open={openDialog === "delete-project"}
            onOpenChange={closeDialog}
            onDelete={() => removeProject(project.id)}
          />
        </>
      )}
    </Page>
  );
}

/**
 * The list's tags as buttons, to show only the tasks with one: pressing the
 * chosen one again shows them all. One row that scrolls sideways, so many tags
 * never push the tasks down.
 */
function TagFilter({
  tags,
  chosen,
  onChoose,
}: {
  tags: string[];
  chosen: string | null;
  onChoose: (tag: string | null) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Filter by tag"
      className="-mx-4 flex gap-2 overflow-x-auto px-4 lg:-mx-6 lg:px-6"
    >
      {tags.map((tag) => {
        const pressed = chosen === tag;
        return (
          <Button
            key={tag}
            size="sm"
            intent={pressed ? "primary" : "secondary"}
            aria-pressed={pressed}
            className="shrink-0"
            onClick={() => onChoose(pressed ? null : tag)}
          >
            {tag}
          </Button>
        );
      })}
    </div>
  );
}

/**
 * Why a list with tasks shows none, in either view. `searched` is whether a
 * search is narrowing them: a chosen tag is always in the list, so with no
 * search only the open filter can hide its tasks.
 */
function NothingShown({ searched }: { searched: boolean }) {
  return searched ? (
    <EmptyState
      icon={MagnifyingGlassIcon}
      title="No matches."
      detail="Search looks in titles, descriptions and tags."
    />
  ) : (
    <EmptyState
      icon={CheckCircleIcon}
      title="Nothing open."
      detail="Everything here is done. Show all to see it."
    />
  );
}

/** The tasks to show as rows under their statuses. */
function TaskGroups({
  tasks,
  projects,
}: {
  tasks: readonly Task[];
  /** Given in a list across projects, so each row names its own */
  projects: Project[] | undefined;
}) {
  return (
    <div className="flex flex-col gap-6">
      {groupByStatus(tasks).map((group) => (
        <section key={group.status} className="flex flex-col">
          <GroupHeader title={statusLabel(group.status)} count={group.tasks.length}>
            <StatusIcon status={group.status} className="size-4 self-center" />
          </GroupHeader>
          <ul className="flex flex-col">
            {group.tasks.map((task) => (
              <li key={task.id}>
                <TaskRow task={task} projects={projects} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** A status's heading, with a count beside it and a rule to the edge, as Meals heads a recipe's sections. */
function GroupHeader({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline gap-2">
      {children}
      <h2 className="font-display text-subhead">{title}</h2>
      <p className="text-caption font-medium text-text-muted tabular-nums">{count}</p>
      <span className="h-px flex-1 self-center bg-border" aria-hidden="true" />
    </div>
  );
}

/** A task's status, title, and what's set of its priority, size, tags and, across projects, its project. */
function TaskRow({ task, projects }: { task: Task; projects: Project[] | undefined }) {
  const project = projects ? projectOf(task, projects) : null;
  return (
    <ListRow
      render={<Link to="/tasks/$taskId" params={{ taskId: task.id }} />}
      leading={<StatusIcon status={task.status} />}
      title={
        <>
          <span className="sr-only">{statusLabel(task.status)}: </span>
          {displayTitle(task)}
        </>
      }
      meta={hasMeta(task, project) ? <TaskMeta task={task} project={project} /> : undefined}
    />
  );
}

function DeleteProjectDialog({
  project,
  taskCount,
  open,
  onOpenChange,
  onDelete,
}: {
  project: Project;
  taskCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
}) {
  const tasksGo =
    taskCount === 0
      ? ""
      : ` Its ${taskCount === 1 ? "task moves" : `${taskCount} tasks move`} to the Inbox.`;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogTitle>Delete project?</DialogTitle>
        <DialogDescription>
          {project.name} will be deleted.{tasksGo}
        </DialogDescription>
        <DialogActions>
          <DialogCancel />
          <Button
            intent="danger"
            onClick={() => {
              onOpenChange(false);
              onDelete();
            }}
          >
            Delete
          </Button>
        </DialogActions>
      </DialogPopup>
    </Dialog>
  );
}
