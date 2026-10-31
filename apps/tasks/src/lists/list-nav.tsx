import {
  FolderSimpleIcon,
  GearIcon,
  ListChecksIcon,
  PlusIcon,
  TrayIcon,
} from "@phosphor-icons/react";
import { AccountPanel, Page, PageCover, save } from "@studio/app";
import { Button, InputDialog, Sheet, SidebarNav, SidebarNavItem } from "@studio/ui";
import { Link, useMatchRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { TASKS_APP } from "../db";
import type { Project } from "../projects/project";
import { useOpenCounts, useTasksSpace } from "../queries";
import type { ListCounts } from "./task-list";

type OpenDialog = "none" | "new-project" | "settings";

/**
 * Every list: all tasks, the Inbox and each project, with how many of their
 * tasks are open. The sidebar on desktop, with the account panel at its foot;
 * the home screen on phones, with the account behind a Settings button.
 */
export function ListNav() {
  const space = useTasksSpace();
  const navigate = useNavigate();
  const lists = useOpenCounts();
  const [openDialog, setOpenDialog] = useState<OpenDialog>("none");
  const closeDialog = (open: boolean) => {
    if (!open) setOpenDialog("none");
  };

  async function createProject(name: string) {
    const project = await space.insert("projects", { name });
    await navigate({ to: "/projects/$projectId", params: { projectId: project.id } });
  }

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <Page
          cover={
            <PageCover
              title="Tasks"
              actions={
                <Button
                  intent="ghost"
                  size="icon"
                  className="lg:hidden"
                  aria-label="Settings"
                  aria-haspopup="dialog"
                  onClick={() => setOpenDialog("settings")}
                >
                  <GearIcon aria-hidden="true" />
                </Button>
              }
            />
          }
        >
          {lists && (
            <ListLinks
              projects={lists.projects}
              openCounts={lists.openCounts}
              onNewProject={() => setOpenDialog("new-project")}
            />
          )}
        </Page>
      </div>

      <div className="border-t border-border px-6 pt-4 pb-6 max-lg:hidden">
        <AccountPanel app={TASKS_APP} />
      </div>

      <Sheet open={openDialog === "settings"} onOpenChange={closeDialog} title="Settings">
        <div className="flex flex-col gap-2">
          <h3 className="text-caption font-medium text-text-muted">Account</h3>
          <AccountPanel app={TASKS_APP} />
        </div>
      </Sheet>
      <InputDialog
        open={openDialog === "new-project"}
        onOpenChange={closeDialog}
        title="New project"
        submitText="Create"
        placeholder="e.g. Kitchen remodel"
        onSubmit={(name) => save(createProject(name))}
      />
    </div>
  );
}

function ListLinks({
  projects,
  openCounts,
  onNewProject,
}: {
  projects: Project[];
  openCounts: ListCounts;
  onNewProject: () => void;
}) {
  const matchRoute = useMatchRoute();

  return (
    <SidebarNav aria-label="Lists" className="gap-1">
      <SidebarNavItem active={!!matchRoute({ to: "/all" })} render={<Link to="/all" />}>
        <ListChecksIcon />
        <NavLabel count={openCounts.all}>All tasks</NavLabel>
      </SidebarNavItem>
      <SidebarNavItem active={!!matchRoute({ to: "/inbox" })} render={<Link to="/inbox" />}>
        <TrayIcon />
        <NavLabel count={openCounts.inbox}>Inbox</NavLabel>
      </SidebarNavItem>

      <div className="mt-5 mb-1 flex items-center justify-between ps-3">
        <h2 className="font-display text-label font-medium text-text-muted">Projects</h2>
        <Button
          intent="ghost"
          size="icon-sm"
          aria-label="New project"
          aria-haspopup="dialog"
          onClick={onNewProject}
        >
          <PlusIcon />
        </Button>
      </div>
      {projects.length === 0 && <p className="ps-3 text-label text-text-muted">No projects yet.</p>}
      {projects.map((project) => (
        <SidebarNavItem
          key={project.id}
          active={!!matchRoute({ to: "/projects/$projectId", params: { projectId: project.id } })}
          render={<Link to="/projects/$projectId" params={{ projectId: project.id }} />}
        >
          <FolderSimpleIcon />
          <NavLabel count={openCounts.byProject.get(project.id) ?? 0}>{project.name}</NavLabel>
        </SidebarNavItem>
      ))}
    </SidebarNav>
  );
}

/** A list's name, truncated, with its open-task count at the end. */
function NavLabel({ count, children }: { count: number; children: ReactNode }) {
  return (
    <>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {count > 0 && (
        <span className="text-caption text-text-muted tabular-nums">
          {count}
          <span className="sr-only"> open</span>
        </span>
      )}
    </>
  );
}
