import { orThrow } from "@studio/utils";
import { expect, test } from "vite-plus/test";
import { countByList, resolveList, tasksIn } from "../src/lists/task-list";
import { parseProjectID } from "../src/projects/project";
import type { Project } from "../src/projects/project";
import { completeTag, tagsFromText, tagsInUse, tagSuggestions } from "../src/tasks/tags";
import { changedText, groupByStatus, matchesSearch, parseTaskID } from "../src/tasks/task";
import type { Task } from "../src/tasks/task";

const kitchen: Project = {
  id: orThrow(parseProjectID("00000000-0000-4000-8000-0000000000a1"), "Test project ID"),
  createdAt: "2026-10-01T12:00:00.000Z",
  name: "Kitchen",
  description: "",
};
const goneProjectId = orThrow(
  parseProjectID("00000000-0000-4000-8000-0000000000a2"),
  "Test project ID",
);

let tasksMade = 0;
function task(fields: Partial<Omit<Task, "id">>): Task {
  tasksMade += 1;
  return {
    id: orThrow(
      parseTaskID(`00000000-0000-4000-8000-${String(tasksMade).padStart(12, "0")}`),
      "Test task ID",
    ),
    createdAt: "2026-10-16T12:00:00.000Z",
    projectId: null,
    title: `Task ${tasksMade}`,
    description: "",
    status: "todo",
    priority: "none",
    size: "none",
    tags: [],
    ...fields,
  };
}

test("tasks group by status, what's moving first, each most pressing then newest first", () => {
  const oldUrgent = task({ priority: "urgent", createdAt: "2026-10-01T00:00:00.000Z" });
  const newLow = task({ priority: "low", createdAt: "2026-10-20T00:00:00.000Z" });
  const oldLow = task({ priority: "low", createdAt: "2026-10-02T00:00:00.000Z" });
  const unprioritized = task({ priority: "none" });
  const started = task({ status: "in-progress" });
  const finished = task({ status: "done" });

  const groups = groupByStatus([finished, unprioritized, oldLow, started, newLow, oldUrgent]);
  expect(groups.map((group) => group.status)).toEqual(["in-progress", "todo", "done"]);
  expect(groups[1]?.tasks).toEqual([oldUrgent, newLow, oldLow, unprioritized]);
});

test("the Inbox holds tasks in no project and in projects that are gone", () => {
  const filed = task({ projectId: kitchen.id });
  const unfiled = task({ projectId: null });
  const orphaned = task({ projectId: goneProjectId });
  const tasks = [filed, unfiled, orphaned];

  expect(tasksIn({ kind: "inbox" }, tasks, [kitchen])).toEqual([unfiled, orphaned]);
  expect(tasksIn({ kind: "project", projectId: kitchen.id }, tasks, [kitchen])).toEqual([filed]);
  expect(tasksIn({ kind: "all" }, tasks, [kitchen])).toEqual(tasks);
  expect(resolveList({ kind: "project", projectId: goneProjectId }, [kitchen])).toBeNull();

  const counts = countByList(
    new Map([
      [kitchen.id, 1],
      [null, 1],
      [goneProjectId, 1],
    ]),
    [kitchen],
  );
  expect(counts.all).toBe(3);
  expect(counts.inbox).toBe(2);
  expect(counts.byProject).toEqual(new Map([[kitchen.id, 1]]));
});

test("a draft saves only the text it changed", () => {
  const saved = { title: "Book the electrician", description: "Before the drywall." };
  expect(changedText(saved, { ...saved })).toEqual({});
  expect(changedText(saved, { ...saved, description: "" })).toEqual({ description: "" });
});

test("search matches titles, descriptions and tags, ignoring case and surrounding space", () => {
  const electrician = task({
    title: "Book the electrician",
    description: "Before the drywall.",
    tags: ["Contractors"],
  });
  expect(matchesSearch(electrician, "  ELECTRIC ")).toBe(true);
  expect(matchesSearch(electrician, "drywall")).toBe(true);
  expect(matchesSearch(electrician, "contractor")).toBe(true);
  expect(matchesSearch(electrician, "plumber")).toBe(false);
  expect(matchesSearch(electrician, "")).toBe(true);
});

test("tags are typed comma-separated, without blanks or repeats that differ only in case", () => {
  expect(tagsFromText(" Electrical ,, waiting,ELECTRICAL, ")).toEqual(["Electrical", "waiting"]);
  expect(
    tagsInUse([task({ tags: ["waiting", "Electrical"] }), task({ tags: ["WAITING"] })]),
  ).toEqual(["Electrical", "waiting"]);
});

test("suggestions match what's typed after the last comma, and completing one starts the next", () => {
  const inUse = ["Electrical", "Plumbing", "waiting"];
  expect(tagSuggestions(inUse, "plu")).toEqual(["Plumbing"]);
  expect(tagSuggestions(inUse, "Plumbing, ")).toEqual(["Electrical", "waiting"]);
  expect(completeTag("Plumbing, wa", "waiting")).toBe("Plumbing, waiting, ");
});
