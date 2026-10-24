import { localDayKey } from "@studio/utils";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { TasksView } from "../tasks/tasks-view";

export const Route = createFileRoute("/tasks")({
  component: Tasks,
});

function Tasks() {
  const navigate = useNavigate();
  return (
    <TasksView
      onOpenDate={(date) =>
        navigate({ to: "/", replace: true, state: { openDayKey: localDayKey(date) } })
      }
    />
  );
}
