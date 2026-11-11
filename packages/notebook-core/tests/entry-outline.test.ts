import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { createEntryActions, writeOutline } from "../src/entries/entry-actions";
import { outlineChange, outlineRows } from "../src/entries/entry-outline";
import type { OutlineRow } from "../src/entries/entry-outline";
import { homeDays, pinnedTrees, readHomeRows } from "../src/entries/entry-queries";
import type { Entry, EntryID } from "../src/entries/entry-schema";
import { dayKey, insertAll, nextEntryID, openTestNotebook } from "../src/testing";
import type { TestNotebook } from "../src/testing";

let space: TestNotebook;

beforeEach(async () => {
  space = await openTestNotebook();
});

afterEach(() => space.close());

const day = new Date(2026, 8, 1);
const date = dayKey("2026-09-01");
const nextDate = dayKey("2026-09-02");

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: nextEntryID(),
    text: "",
    createdAt: "2026-09-01T10:00:00.000Z",
    date,
    sortKey: "a0",
    parentId: null,
    pinned: false,
    collapsed: false,
    kind: "note",
    status: null,
    ...overrides,
  } as Entry;
}

function row(id: EntryID, depth: number, text: string, overrides: Partial<OutlineRow> = {}) {
  const content = { kind: "note", text, status: null } as const;
  return { id, depth, date, content, collapsed: false, ...overrides };
}

/** The day's document, as its editor would load it. */
async function dayDocument(): Promise<OutlineRow[]> {
  const rows = await space.read((tx) => readHomeRows(tx, { first: date, last: date }));
  return outlineRows(homeDays(rows, [day])[0]!.entries);
}

async function pinnedDocument(): Promise<OutlineRow[]> {
  return outlineRows(pinnedTrees(await space.read((tx) => readHomeRows(tx, undefined))));
}

/** Writes what doc changed since base, as an editor does when it saves. */
async function save(base: OutlineRow[], doc: OutlineRow[], pinNewRoots = false): Promise<void> {
  const change = outlineChange(base, doc);
  if (change) await space.transaction((tx) => writeOutline(tx, change, pinNewRoots));
}

/** A document as lines of text, indented by depth, to compare at a glance. */
const lines = (rows: OutlineRow[]) => rows.map((r) => `${"  ".repeat(r.depth)}${r.content.text}`);

test("a document reads trees in order, leaving out folded children", async () => {
  const parent = entry({ text: "parent", sortKey: "a0" });
  const folded = entry({ text: "folded", sortKey: "a1", collapsed: true });
  await insertAll(space, [
    parent,
    entry({ text: "child", parentId: parent.id, sortKey: "a0" }),
    folded,
    entry({ text: "hidden", parentId: folded.id, sortKey: "a0" }),
  ]);

  const doc = await dayDocument();
  expect(lines(doc)).toEqual(["parent", "  child", "folded"]);
  expect(doc.map((r) => r.collapsed)).toEqual([false, false, true]);
});

test("Home reads each row once: the days on screen, and every pinned entry's whole day", async () => {
  const offScreen = dayKey("2026-08-01");
  const pinnedOff = entry({ text: "pinned off", date: offScreen, pinned: true });
  await insertAll(space, [
    entry({ text: "on screen", sortKey: "a0" }),
    entry({ text: "pinned on screen", sortKey: "a1", pinned: true }),
    pinnedOff,
    entry({ text: "its child", date: offScreen, parentId: pinnedOff.id }),
    entry({ text: "its neighbour", date: offScreen, sortKey: "a1" }),
    entry({ text: "unpinned day", date: dayKey("2026-08-02") }),
  ]);

  const rows = await space.read((tx) => readHomeRows(tx, { first: date, last: date }));
  expect(rows.map((r) => r.text).toSorted()).toEqual([
    "its child",
    "its neighbour",
    "on screen",
    "pinned off",
    "pinned on screen",
  ]);
});

test("an unchanged document has nothing to write", async () => {
  await insertAll(space, [entry({ text: "one" })]);
  const doc = await dayDocument();
  expect(outlineChange(doc, doc)).toBeNull();
});

test("typing writes only the text, so a task ticked elsewhere meanwhile stays ticked", async () => {
  const task = entry({ text: "call", kind: "task", status: "incomplete" });
  await insertAll(space, [task]);
  const base = await dayDocument();
  await space.update("entries", task.id, { status: "complete" });

  await save(base, [{ ...base[0]!, content: { ...base[0]!.content, text: "call Ada" } }]);

  expect(await space.get("entries", task.id)).toMatchObject({
    text: "call Ada",
    status: "complete",
  });
});

test("rows added between, before and after stored rows read back where they were typed", async () => {
  const one = entry({ text: "one", sortKey: "a0" });
  const two = entry({ text: "two", sortKey: "a1" });
  await insertAll(space, [one, two]);
  const base = await dayDocument();

  const doc = [
    row(nextEntryID(), 0, "first"),
    base[0]!,
    row(nextEntryID(), 0, "middle"),
    row(nextEntryID(), 1, "nested"),
    base[1]!,
    row(nextEntryID(), 0, "last"),
  ];
  await save(base, doc);

  expect(lines(await dayDocument())).toEqual(["first", "one", "middle", "  nested", "two", "last"]);
  // The stored rows kept their ranks: only new rows were written.
  expect(await space.get("entries", one.id)).toMatchObject({ sortKey: "a0" });
  expect(await space.get("entries", two.id)).toMatchObject({ sortKey: "a1" });
});

test("a row merged away hands its children to the row above", async () => {
  const above = entry({ text: "above", sortKey: "a0" });
  const first = entry({ text: "first", parentId: above.id, sortKey: "a0" });
  const merged = entry({ text: "merged", sortKey: "a1" });
  const child = entry({ text: "child", parentId: merged.id, sortKey: "a0" });
  await insertAll(space, [above, first, merged, child]);
  const base = await dayDocument();
  expect(lines(base)).toEqual(["above", "  first", "merged", "  child"]);

  // Backspace at the start of "merged" joins it to "first", the row above it.
  const [aboveRow, firstRow, , childRow] = base;
  const joined = { ...firstRow!, content: { ...firstRow!.content, text: "firstmerged" } };
  await save(base, [aboveRow!, joined, childRow!]);

  expect(lines(await dayDocument())).toEqual(["above", "  firstmerged", "  child"]);
  expect(await space.get("entries", merged.id)).toBeUndefined();
  expect(await space.get("entries", child.id)).toMatchObject({ parentId: above.id });
});

test("a removed row with folded children is cleared rather than deleted", async () => {
  const folded = entry({ text: "folded", collapsed: true });
  const hidden = entry({ text: "hidden", parentId: folded.id });
  await insertAll(space, [folded, hidden]);
  const base = await dayDocument();

  await save(base, []);

  expect(await space.get("entries", folded.id)).toMatchObject({ text: "" });
  expect(await space.get("entries", hidden.id)).toMatchObject({ parentId: folded.id });
});

test("reordering siblings rewrites as few ranks as it can", async () => {
  const rows = ["a0", "a1", "a2", "a3"].map((sortKey) => entry({ text: sortKey, sortKey }));
  await insertAll(space, rows);
  const base = await dayDocument();

  // The last row moves to the top.
  await save(base, [base[3]!, base[0]!, base[1]!, base[2]!]);

  expect(lines(await dayDocument())).toEqual(["a3", "a0", "a1", "a2"]);
  for (const kept of rows.slice(0, 3)) {
    expect(await space.get("entries", kept.id)).toMatchObject({ sortKey: kept.sortKey });
  }
});

test("a row another device deleted is neither edited nor stored again", async () => {
  const gone = entry({ text: "gone" });
  await insertAll(space, [gone]);
  const base = await dayDocument();
  await space.delete("entries", gone.id);

  // This device still shows the row, edits it, and adds one after it.
  const edited = { ...base[0]!, content: { ...base[0]!.content, text: "gone?" } };
  await save(base, [edited, row(nextEntryID(), 0, "new")]);

  expect(lines(await dayDocument())).toEqual(["new"]);
});

test("a row typed into Pinned is pinned, on the day of the row above it, right after that row", async () => {
  const pinned = entry({ text: "pinned", sortKey: "a0", pinned: true });
  const unpinned = entry({ text: "unpinned", sortKey: "a1" });
  const later = entry({ text: "later", date: nextDate, pinned: true });
  await insertAll(space, [pinned, unpinned, later]);
  const base = await pinnedDocument();
  expect(lines(base)).toEqual(["pinned", "later"]);

  await save(base, [base[0]!, row(nextEntryID(), 0, "typed"), base[1]!], true);

  expect(lines(await pinnedDocument())).toEqual(["pinned", "typed", "later"]);
  // Its day shows it between the pinned row and the one that followed it there.
  expect(lines(await dayDocument())).toEqual(["pinned", "typed", "unpinned"]);
});

test("a tree moved under a root of another day is refiled with it", async () => {
  const root = entry({ text: "root", pinned: true });
  const other = entry({ text: "other", date: nextDate, pinned: true });
  const child = entry({ text: "child", date: nextDate, parentId: other.id });
  await insertAll(space, [root, other, child]);
  const base = await pinnedDocument();
  expect(lines(base)).toEqual(["root", "other", "  child"]);

  // "other" is joined onto "root", so its child nests under "root" instead.
  const joined = { ...base[0]!, content: { ...base[0]!.content, text: "rootother" } };
  await save(base, [joined, { ...base[2]!, date }], true);

  expect(lines(await pinnedDocument())).toEqual(["rootother", "  child"]);
  expect(await space.get("entries", child.id)).toMatchObject({ parentId: root.id, date });
});

test("outdenting a row files it right after its old parent, whose later children stay", async () => {
  const parent = entry({ text: "parent", sortKey: "a0" });
  const first = entry({ text: "first", parentId: parent.id, sortKey: "a0" });
  const second = entry({ text: "second", parentId: parent.id, sortKey: "a1" });
  const next = entry({ text: "next", sortKey: "a1" });
  await insertAll(space, [parent, first, second, next]);
  const base = await dayDocument();

  // As the editor lifts a row: past its old parent's other children.
  const [p, f, s, n] = base;
  await save(base, [p!, s!, { ...f!, depth: 0 }, n!]);

  expect(lines(await dayDocument())).toEqual(["parent", "  second", "first", "next"]);
});

test("a row nested and lifted out again by the document comes out unpinned, even if pinned meanwhile", async () => {
  const parent = entry({ text: "parent", sortKey: "a0" });
  const pinned = entry({ text: "pinned", sortKey: "a1", pinned: true });
  await insertAll(space, [parent, pinned]);
  const base = await dayDocument();
  const nested = base.map((r) => (r.id === pinned.id ? { ...r, depth: 1 } : r));
  await save(base, nested);
  expect(await space.get("entries", pinned.id)).toMatchObject({
    parentId: parent.id,
    pinned: false,
  });

  // Field-by-field sync can leave a pin from one device on a row another nested.
  await space.update("entries", pinned.id, { pinned: true });
  await save(nested, base);
  expect(await space.get("entries", pinned.id)).toMatchObject({ parentId: null, pinned: false });
});

test("an entry's actions still read what the document wrote", async () => {
  const base = await dayDocument();
  const parent = row(nextEntryID(), 0, "parent");
  const child = row(nextEntryID(), 0, "child");
  await save(base, [parent, child]);

  await createEntryActions(space).indentEntry(child.id);

  expect(lines(await dayDocument())).toEqual(["parent", "  child"]);
});
