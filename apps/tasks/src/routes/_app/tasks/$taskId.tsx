import { orThrow } from "@studio/utils";
import { createFileRoute } from "@tanstack/react-router";
import { parseTaskID } from "../../../tasks/task";
import type { TaskID } from "../../../tasks/task";
import { TaskPage } from "../../../tasks/task-page";

export const Route = createFileRoute("/_app/tasks/$taskId")({
  params: {
    parse: ({ taskId }: { taskId: string }): { taskId: TaskID } => ({
      taskId: orThrow(parseTaskID(taskId), "Task link"),
    }),
    stringify: ({ taskId }: { taskId: TaskID }) => ({ taskId }),
  },
  component: TaskRoute,
});

function TaskRoute() {
  const { taskId } = Route.useParams();
  return <TaskPage key={taskId} taskId={taskId} />;
}
