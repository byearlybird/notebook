import { expect, test } from "vite-plus/test";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { collection, s } from "@byearlybird/starling-client";
import type { Infer, Watchable } from "@byearlybird/starling-client";
import { memoryStorage, openSpace } from "@byearlybird/starling-client/testing";
import { unusedRelay } from "@byearlybird/starling-client/test-utils";
import { useQuery } from "./use-query";
import type { QueryState } from "./use-query";

// The DOM is Vitest's happy-dom environment (vite.config.ts); this tells React that tests wrap updates in act().
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const noteSchema = s.object({ id: s.string(), title: s.string(), done: s.boolean() });
const taskSchema = s.object({ id: s.string(), title: s.string() });
type Note = Infer<typeof noteSchema>;

async function openDB() {
  return openSpace({
    storage: memoryStorage(),
    relay: unusedRelay,
    collections: {
      notes: collection({ schema: noteSchema, key: "id" }),
      tasks: collection({ schema: taskSchema, key: "id" }),
    },
  });
}

async function waitFor(rendered: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt++) {
    if (rendered()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  throw new Error("Query result did not render");
}

test("useQuery reruns only when its deps change, not when an inline callback is recreated", async () => {
  const db = await openDB();
  await db.insert("notes", { id: "active", title: "Active", done: false });
  await db.insert("notes", { id: "complete", title: "Complete", done: true });
  // Counts watches started and stopped.
  let watches = 0;
  let stops = 0;
  const counted: Watchable<Parameters<Parameters<typeof db.read>[0]>[0]> = {
    watch(read, onData, onError) {
      watches++;
      const stop = db.watch(read, onData, onError);
      return () => {
        stops++;
        stop();
      };
    },
  };
  const container = document.createElement("div");
  const root = createRoot(container);
  const states: QueryState<Note[]>[] = [];
  let mounted = true;

  function View({ done }: { done: boolean }) {
    const state = useQuery(counted, async (tx) => await tx.query("notes", { where: { done } }), [
      done,
    ]);
    states.push(state);
    return (
      <div>
        {state.kind === "loading" ? "Loading" : state.data?.map((note) => note.title).join(",")}
      </div>
    );
  }

  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <View done={false} />
        </StrictMode>,
      ),
    );
    await waitFor(() => container.textContent === "Active");
    const initialWatches = watches;

    await act(async () =>
      root.render(
        <StrictMode>
          <View done={false} />
        </StrictMode>,
      ),
    );
    expect(watches).toBe(initialWatches);

    const beforeChange = states.length;
    await act(async () =>
      root.render(
        <StrictMode>
          <View done={true} />
        </StrictMode>,
      ),
    );
    expect(states.slice(beforeChange).some((state) => state.kind === "loading")).toBe(true);
    await waitFor(() => container.textContent === "Complete");

    await act(async () => {
      await db.update("notes", "complete", { title: "Revised" });
    });
    await waitFor(() => container.textContent === "Revised");

    await act(async () => root.unmount());
    mounted = false;
    expect(stops).toBe(watches);
  } finally {
    if (mounted) await act(async () => root.unmount());
  }
});

test("useQuery exposes read errors and recovers when its deps change", async () => {
  const db = await openDB();
  await db.insert("notes", { id: "first", title: "First", done: true });
  const container = document.createElement("div");
  const root = createRoot(container);

  function View({ invalid }: { invalid: boolean }) {
    const state = useQuery(
      db,
      (tx) => tx.query("notes", { where: invalid ? {} : { done: true } }),
      [invalid],
    );
    return (
      <div>
        {state.kind === "loading"
          ? "Loading"
          : state.kind === "error"
            ? "Error"
            : state.data[0]?.title}
      </div>
    );
  }

  try {
    await act(async () => root.render(<View invalid />));
    await waitFor(() => container.textContent === "Error");

    await act(async () => root.render(<View invalid={false} />));
    await waitFor(() => container.textContent === "First");
  } finally {
    await act(async () => root.unmount());
  }
});

test("useQuery keeps the last data when a later read fails", async () => {
  const db = await openDB();
  await db.insert("notes", { id: "first", title: "First", done: true });
  const container = document.createElement("div");
  const root = createRoot(container);
  let failRead = false;

  function View() {
    const state = useQuery(
      db,
      async (tx) => {
        const data = await tx.query("notes");
        if (failRead) throw new Error("Read failed");
        return data;
      },
      [],
    );
    return (
      <div>
        {state.kind === "loading"
          ? "Loading"
          : `${state.data?.[0]?.title}${state.kind === "error" ? "/Error" : ""}`}
      </div>
    );
  }

  try {
    await act(async () => root.render(<View />));
    await waitFor(() => container.textContent === "First");

    failRead = true;
    await act(async () => {
      await db.update("notes", "first", { title: "Updated" });
    });
    await waitFor(() => container.textContent === "First/Error");
  } finally {
    await act(async () => root.unmount());
  }
});

test("useQuery reads several collections together and follows changes to each", async () => {
  const db = await openDB();
  await db.insert("notes", { id: "first", title: "First", done: false });
  const container = document.createElement("div");
  const root = createRoot(container);

  function View({ id }: { id: string }) {
    const state = useQuery(
      db,
      async (tx) => ({
        note: await tx.get("notes", id),
        tasks: (await tx.query("tasks")).length,
      }),
      [id],
    );
    return (
      <div>
        {state.kind !== "ready"
          ? "Loading"
          : `${state.data.note?.title ?? "Missing"}/${state.data.tasks}`}
      </div>
    );
  }

  try {
    await act(async () => root.render(<View id="first" />));
    await waitFor(() => container.textContent === "First/0");

    await act(async () => {
      await db.update("notes", "first", { title: "Revised" });
    });
    await waitFor(() => container.textContent === "Revised/0");

    await act(async () => {
      await db.insert("tasks", { id: "t", title: "Task" });
    });
    await waitFor(() => container.textContent === "Revised/1");

    await act(async () => root.render(<View id="other" />));
    await waitFor(() => container.textContent === "Missing/1");

    await act(async () => {
      await db.insert("notes", { id: "other", title: "Other", done: true });
    });
    await waitFor(() => container.textContent === "Other/1");
  } finally {
    await act(async () => root.unmount());
  }
});
