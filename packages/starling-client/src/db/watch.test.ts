import { expect, test } from "vite-plus/test";
import { openStorage, openTestDB } from "./test-utils";
import type { TestDB } from "./test-utils";
import { watch } from "./watch";
import type { WatchSource } from "./watch";

/** A database on SQLite, where commits and reads interleave as they do in a browser. */
async function openDB(): Promise<TestDB> {
  return openTestDB(await openStorage());
}
type ReadTx = Parameters<Parameters<TestDB["read"]>[0]>[0];

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = () => done();
  });
  return { promise, resolve };
}

type Delivery<T> = { data: T | undefined; error: unknown };

/** Watches `read`, keeping every delivery and resolving `next()` with the next one. */
function record<Data>(db: WatchSource<ReadTx>, read: (tx: ReadTx) => Data | Promise<Data>) {
  const deliveries: Delivery<Awaited<Data>>[] = [];
  let receive: ((delivery: Delivery<Awaited<Data>>) => void) | undefined;
  const push = (delivery: Delivery<Awaited<Data>>) => {
    deliveries.push(delivery);
    receive?.(delivery);
    receive = undefined;
  };
  const stop = watch(
    db,
    read,
    (data) => push({ data, error: undefined }),
    (error) => push({ data: undefined, error }),
  );
  const next = () =>
    new Promise<Delivery<Awaited<Data>>>((resolve) => {
      receive = resolve;
    });
  return { deliveries, stop, next };
}

test("watch loads and republishes after commits to the collections it read", async () => {
  const db = await openDB();
  const notes = record(db, async (tx) => await tx.query("notes", { where: { done: true } }));
  expect(await notes.next()).toEqual({ data: [], error: undefined });

  const inserted = notes.next();
  await db.transaction(async (tx) => {
    await tx.insert("notes", { id: "first", title: "First", done: true });
    await tx.insert("notes", { id: "second", title: "Second", done: false });
  });
  expect(await inserted).toEqual({
    data: [{ id: "first", title: "First", done: true }],
    error: undefined,
  });

  const unchanged = notes.next();
  await db.update("notes", "second", { title: "Revised" });
  expect(await unchanged).toEqual({
    data: [{ id: "first", title: "First", done: true }],
    error: undefined,
  });

  // Commits to collections it did not read do not rerun it.
  await db.insert("tasks", { id: "task", title: "Other collection" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(notes.deliveries).toHaveLength(3);

  notes.stop();
  notes.stop();
  await db.update("notes", "first", { title: "After stop" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(notes.deliveries).toHaveLength(3);
});

test("watch follows every collection a read uses, including ones it reaches only sometimes", async () => {
  const db = await openDB();
  // Reads tasks only once the note exists.
  const joined = record(db, async (tx) => {
    const note = await tx.get("notes", "n");
    return note && { note, tasks: (await tx.query("tasks")).map((task) => task.title) };
  });
  expect((await joined.next()).data).toBeUndefined();

  const tasksBeforeNote = joined.deliveries.length;
  await db.insert("tasks", { id: "t1", title: "Before" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(joined.deliveries).toHaveLength(tasksBeforeNote);

  const noted = joined.next();
  await db.insert("notes", { id: "n", title: "Note", done: false });
  expect((await noted).data).toEqual({
    note: { id: "n", title: "Note", done: false },
    tasks: ["Before"],
  });

  const tasked = joined.next();
  await db.insert("tasks", { id: "t2", title: "After" });
  expect((await tasked).data).toEqual({
    note: { id: "n", title: "Note", done: false },
    tasks: ["Before", "After"],
  });
  joined.stop();
});

test("watch follows the collections state reads", async () => {
  const db = await openDB();
  const state = record(db, (tx) => tx.state("notes", "n"));
  expect((await state.next()).data).toEqual({ kind: "absent" });

  const inserted = state.next();
  await db.insert("notes", { id: "n", title: "Note", done: false });
  expect((await inserted).data).toEqual({
    kind: "live",
    record: { id: "n", title: "Note", done: false },
  });

  const deleted = state.next();
  await db.delete("notes", "n");
  expect((await deleted).data).toEqual({ kind: "deleted" });
  state.stop();
});

test("watch delivers read errors and recovers on a later successful read", async () => {
  const db = await openDB();
  await db.insert("notes", { id: "first", title: "First", done: true });
  let failRead = false;
  const notes = record(db, async (tx) => {
    const data = await tx.query("notes");
    if (failRead) throw new Error("Read failed");
    return data;
  });

  expect(await notes.next()).toEqual({
    data: [{ id: "first", title: "First", done: true }],
    error: undefined,
  });
  failRead = true;
  const failed = notes.next();
  await db.update("notes", "first", { title: "Updated" });
  expect((await failed).error).toBeInstanceOf(Error);

  // A failed read still reruns after commits to what it read before failing.
  failRead = false;
  const recovered = notes.next();
  await db.update("notes", "first", { title: "Recovered" });
  expect(await recovered).toEqual({
    data: [{ id: "first", title: "Recovered", done: true }],
    error: undefined,
  });
  notes.stop();
});

test("watch follows collections read a page at a time", async () => {
  const db = await openDB();
  const notes = record(db, async (tx) => (await tx.queryPage("notes", { limit: 1 })).data);
  expect(await notes.next()).toEqual({ data: [], error: undefined });

  const inserted = notes.next();
  await db.insert("notes", { id: "first", title: "First" });
  expect(await inserted).toEqual({ data: [{ id: "first", title: "First" }], error: undefined });
  notes.stop();
});

test("watch follows collections it counts", async () => {
  const db = await openDB();
  const counts = record(db, async (tx) => [
    await tx.count("notes"),
    await tx.countBy("tasks", "title"),
  ]);
  expect(await counts.next()).toEqual({ data: [0, new Map()], error: undefined });

  const note = counts.next();
  await db.insert("notes", { id: "first", title: "First" });
  expect(await note).toEqual({ data: [1, new Map()], error: undefined });
  const task = counts.next();
  await db.insert("tasks", { id: "task", title: "Task" });
  expect(await task).toEqual({ data: [1, new Map([["Task", 1]])], error: undefined });
  counts.stop();
});

test("watch reports an initial read error", async () => {
  const db = await openDB();
  const notes = record(db, (tx) => tx.query("notes", { where: {} }));
  expect((await notes.next()).error).toBeInstanceOf(TypeError);
  notes.stop();
});

test("watch ignores superseded reads and results after stop", async () => {
  const db = await openDB();
  // Reads hold their result at a gate until released, so a test can finish them out of order.
  const gates = new Map<
    number,
    { started: ReturnType<typeof deferred>; release: ReturnType<typeof deferred> }
  >();
  const gate = (call: number) => {
    if (!gates.has(call)) gates.set(call, { started: deferred(), release: deferred() });
    return gates.get(call)!;
  };
  let readCount = 0;
  const gated: WatchSource<ReadTx> = {
    subscribe: db.subscribe,
    read: async (run) => {
      const result = await db.read(run);
      const { started, release } = gate(++readCount);
      started.resolve();
      await release.promise;
      return result;
    },
  };
  const notes = record(gated, async (tx) => (await tx.query("notes")).map((note) => note.title));
  const loaded = notes.next();
  gate(1).release.resolve();
  expect((await loaded).data).toEqual([]);

  // A second read starts, then a third; the third finishes first and the second is ignored.
  await db.insert("notes", { id: "a", title: "A", done: false });
  await gate(2).started.promise;
  await db.insert("notes", { id: "b", title: "B", done: false });
  await gate(3).started.promise;
  const latest = notes.next();
  gate(3).release.resolve();
  expect((await latest).data).toEqual(["A", "B"]);
  gate(2).release.resolve();
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(notes.deliveries).toHaveLength(2);

  // A read that finishes after stop publishes nothing.
  await db.insert("notes", { id: "c", title: "C", done: false });
  await gate(4).started.promise;
  notes.stop();
  gate(4).release.resolve();
  await db.insert("notes", { id: "d", title: "D", done: false });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(notes.deliveries).toHaveLength(2);
});

test("watch reruns when a commit lands while a read is learning what it uses", async () => {
  const db = await openDB();
  const snapshotTaken = deferred();
  const resume = deferred();
  let reads = 0;
  const paused: WatchSource<ReadTx> = {
    subscribe: db.subscribe,
    read: async (run) => {
      const result = await db.read(run);
      if (++reads === 1) {
        snapshotTaken.resolve();
        await resume.promise;
      }
      return result;
    },
  };
  const notes = record(paused, async (tx) => (await tx.query("notes")).map((note) => note.title));
  await snapshotTaken.promise;
  // The first read's snapshot misses this insert, and it has not yet told watch what it used.
  await db.insert("notes", { id: "a", title: "A", done: false });
  resume.resolve();
  const titles: (string[] | undefined)[] = [];
  while (titles.at(-1)?.length !== 1) titles.push((await notes.next()).data);
  expect(titles.at(-1)).toEqual(["A"]);
  notes.stop();
});

test("watch keeps an ordered, limited list current", async () => {
  const db = await openDB();
  for (const title of ["b", "d", "a"]) await db.insert("notes", { id: title, title, done: false });
  const titles = record(db, async (tx) =>
    (await tx.query("notes", { orderBy: { field: "title", direction: "desc" }, limit: 2 })).map(
      ({ title }) => title,
    ),
  );
  expect((await titles.next()).data).toEqual(["d", "b"]);
  const inserted = titles.next();
  await db.insert("notes", { id: "c", title: "c", done: true });
  expect((await inserted).data).toEqual(["d", "c"]);
  titles.stop();
});
