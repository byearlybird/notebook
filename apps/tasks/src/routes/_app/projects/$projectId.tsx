import { orThrow } from "@studio/utils";
import { createFileRoute } from "@tanstack/react-router";
import { TaskListPage } from "../../../lists/task-list-page";
import { parseProjectID } from "../../../projects/project";
import type { ProjectID } from "../../../projects/project";

export const Route = createFileRoute("/_app/projects/$projectId")({
  params: {
    parse: ({ projectId }: { projectId: string }): { projectId: ProjectID } => ({
      projectId: orThrow(parseProjectID(projectId), "Project link"),
    }),
    stringify: ({ projectId }: { projectId: ProjectID }) => ({ projectId }),
  },
  component: ProjectRoute,
});

function ProjectRoute() {
  const { projectId } = Route.useParams();
  // One project replaces another in place; start each from a clean slate
  return <TaskListPage key={projectId} list={{ kind: "project", projectId }} />;
}
