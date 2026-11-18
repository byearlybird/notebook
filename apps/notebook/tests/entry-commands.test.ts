import { expect, test } from "vite-plus/test";
import { applyCommand, IDLE, runWrite } from "../src/editor/entry-commands";
import type {
  EditorContext,
  EditorState,
  Effect,
  EntryCommand,
} from "../src/editor/entry-commands";
import { visibleRows } from "../src/editor/visible-rows";
import { createEntryActions } from "../src/entries/entry-actions";
import type { EntryNode } from "../src/entries/entry-model";
import type { Entry } from "../src/entries/entry-schema";
import { dayKey, entryID, insertAll, nextEntryID, openTestNotebook } from "./testing";

let made = 0;

/** A top-level note on 1 September, ranked after those made before it. */
function note(id: string, text: string): Entry {
  made += 1;
  return {
    id: entryID(id),
    text,
    createdAt: "2026-09-01T10:00:00.000Z",
    date: dayKey("2026-09-01"),
    sortKey: `a${String(made).padStart(3, "0")}`,
    parentId: null,
    pinned: false,
    collapsed: false,
    kind: "note",
    status: null,
  };
}

function task(id: string, text: string, status: "incomplete" | "complete"): Entry {
  return { ...note(id, text), kind: "task", status };
}

/** entry with children nested under it, each filed under it. */
function tree(entry: Entry, children: EntryNode[] = []): EntryNode {
  return {
    ...entry,
    children: children.map((child) => ({ ...child, parentId: entry.id })),
  };
}

const milk = note("milk", "buy milk");
const eggs = note("eggs", "eggs");
const call = task("call", "call the vet", "incomplete");
// The next day's rows, which the caret and a selection step on into.
const walk = { ...note("walk", "walk"), date: dayKey("2026-09-02") };

/** An editor showing nodes, whose new entries get the ids "new-1", "new-2", in the order made. */
function editorOver(nodes: EntryNode[]): EditorContext {
  let created = 0;
  const entries = new Map<Entry["id"], Entry>();
  const visit = (node: EntryNode) => {
    entries.set(node.id, node);
    node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return {
    newId: () => {
      created += 1;
      return entryID(`new-${created}`);
    },
    entries,
    rows: visibleRows(nodes),
  };
}

/** One day's editor showing milk, eggs and call, with walk on the day after. */
const dayEditor = () => editorOver([milk, eggs, call, walk].map((entry) => tree(entry)));

/** Runs commands in order from a closed editor, returning the last step. */
function after(commands: EntryCommand[], context = dayEditor()) {
  let state: EditorState = IDLE;
  let effects: Effect[] = [];
  for (const command of commands) ({ state, effects } = applyCommand(state, command, context));
  return { state, effects };
}

const at = (offset: number) => ({ kind: "range", start: offset, end: offset }) as const;
const openMilk: EntryCommand = { kind: "open", id: milk.id, caret: at(3) };
const openEggs: EntryCommand = { kind: "open", id: eggs.id, caret: at(0) };
const day = new Date(2026, 8, 1);

test("typing changes the open row's text and saves it once typing pauses", () => {
  const { state, effects } = after([openMilk, { kind: "type", text: "buy oat milk" }]);

  expect(state).toEqual({ mode: "editing", id: milk.id, text: "buy oat milk", caret: at(3) });
  expect(effects).toEqual([{ kind: "saveTextSoon", id: milk.id, text: "buy oat milk" }]);
});

test("closing a row writes its text trimmed, in place of the pending save", () => {
  const { state, effects } = after([
    openMilk,
    { kind: "type", text: "  buy oat milk " },
    { kind: "commit" },
  ]);

  expect(state).toEqual(IDLE);
  expect(effects).toEqual([
    { kind: "cancelPendingSave" },
    {
      kind: "write",
      write: { kind: "update", id: milk.id, text: "buy oat milk", change: null },
      shown: [{ kind: "text", id: milk.id, text: "buy oat milk" }],
    },
  ]);
});

test("closing a row left blank deletes it, and the row standing in for it", () => {
  const { effects } = after([openMilk, { kind: "type", text: "  " }, { kind: "commit" }]);

  expect(effects).toEqual([
    { kind: "cancelPendingSave" },
    { kind: "discardUnsaved", id: milk.id },
    { kind: "write", write: { kind: "deleteEmpty", id: milk.id }, shown: [] },
  ]);
});

test("a blur from a row that is no longer the open one closes nothing", () => {
  const opened = after([openMilk, openEggs]);

  const { state, effects } = applyCommand(opened.state, { kind: "blur", id: milk.id }, dayEditor());

  expect(state).toMatchObject({ mode: "editing", id: eggs.id });
  expect(effects).toEqual([]);
});

test("adding a row closes the open one first, then stores and opens the new one", () => {
  const { state, effects } = after([
    openMilk,
    {
      kind: "add",
      date: day,
      parentId: null,
      entryKind: "task",
      position: { kind: "after", entryId: milk.id },
    },
  ]);

  const id = entryID("new-1");
  const content = { kind: "task", text: "", status: "incomplete" };
  const position = { kind: "after", entryId: milk.id };
  expect(state).toEqual({ mode: "editing", id, text: "", caret: at(0) });
  expect(effects.map((effect) => effect.kind)).toEqual(["cancelPendingSave", "write", "write"]);
  expect(effects.at(-1)).toEqual({
    kind: "write",
    write: { kind: "create", id, date: day, content, parentId: null, position },
    shown: [
      {
        kind: "content",
        id,
        content,
        filing: { date: dayKey("2026-09-01"), parentId: null, position },
      },
    ],
  });
});

test("a row added beside another takes its kind and list: below it, or above it after the sibling before", () => {
  const child = note("child", "child");
  const context = () => editorOver([tree(milk, [tree(child)]), tree(call)]);
  const created = (commands: EntryCommand[]) => {
    const { effects } = after(commands, context());
    const last = effects.at(-1);
    return last?.kind === "write" ? last.write : null;
  };

  expect(created([{ kind: "addBeside", id: call.id, side: "below" }])).toMatchObject({
    kind: "create",
    content: { kind: "task", status: "incomplete" },
    parentId: null,
    position: { kind: "after", entryId: call.id },
  });
  expect(created([{ kind: "addBeside", id: call.id, side: "above" }])).toMatchObject({
    position: { kind: "after", entryId: milk.id },
  });
  // The first of its list has no sibling to go after.
  expect(created([{ kind: "addBeside", id: child.id, side: "above" }])).toMatchObject({
    content: { kind: "note" },
    parentId: milk.id,
    position: { kind: "start" },
  });
});

test("a split keeps one text, files the rest below in order, and opens the last part", () => {
  const { state, effects } = after([
    openMilk,
    {
      kind: "split",
      id: milk.id,
      keepText: "buy",
      keepTask: null,
      rows: [
        { text: "milk", task: null, depth: 0 },
        { text: "eggs", task: null, depth: 0 },
      ],
      caretOffset: 2,
    },
  ]);

  const first = entryID("new-1");
  const second = entryID("new-2");
  expect(state).toEqual({ mode: "editing", id: second, text: "eggs", caret: at(2) });
  const filing = { date: milk.date, parentId: null };
  expect(effects).toEqual([
    { kind: "cancelPendingSave" },
    {
      kind: "write",
      write: {
        kind: "split",
        id: milk.id,
        keep: { text: "buy", task: null },
        parts: [
          { id: first, content: { kind: "note", text: "milk", status: null }, parentId: null },
          { id: second, content: { kind: "note", text: "eggs", status: null }, parentId: null },
        ],
      },
      shown: [
        { kind: "text", id: milk.id, text: "buy" },
        {
          kind: "content",
          id: first,
          content: { kind: "note", text: "milk", status: null },
          filing: { ...filing, position: { kind: "after", entryId: milk.id } },
        },
        {
          kind: "content",
          id: second,
          content: { kind: "note", text: "eggs", status: null },
          filing: { ...filing, position: { kind: "after", entryId: first } },
        },
      ],
    },
  ]);
});

test("a pasted list nests its rows: under the row split, and under the rows it makes", () => {
  const { state, effects } = after([
    openMilk,
    {
      kind: "split",
      id: milk.id,
      keepText: "shop",
      keepTask: "incomplete",
      rows: [
        { text: "dairy", task: null, depth: 1 },
        { text: "after", task: "complete", depth: 0 },
        { text: "under after", task: null, depth: 1 },
      ],
      caretOffset: 0,
    },
  ]);

  const [dairy, afterId, under] = [entryID("new-1"), entryID("new-2"), entryID("new-3")];
  expect(state).toMatchObject({ mode: "editing", id: under });
  const [, splitWrite] = effects;
  expect(splitWrite).toMatchObject({
    kind: "write",
    write: {
      keep: { text: "shop", task: "incomplete" },
      parts: [
        { id: dairy, content: { kind: "note", text: "dairy" }, parentId: milk.id },
        { id: afterId, content: { kind: "task", status: "complete" }, parentId: null },
        { id: under, parentId: afterId },
      ],
    },
    // Each shows where its write will file it: first under its parent, or after the row before it.
    shown: [
      { id: milk.id, content: { kind: "task", text: "shop", status: "incomplete" } },
      { id: dairy, filing: { parentId: milk.id, position: { kind: "start" } } },
      { id: afterId, filing: { parentId: null, position: { kind: "after", entryId: milk.id } } },
      { id: under, filing: { parentId: afterId, position: { kind: "start" } } },
    ],
  });
});

test("joining the row above takes the text as typed, the caret where the two meet", () => {
  const { state, effects } = after([
    openEggs,
    { kind: "type", text: " and eggs" },
    { kind: "mergePrevious", id: eggs.id },
  ]);

  expect(state).toEqual({
    mode: "editing",
    id: milk.id,
    text: "buy milk and eggs",
    caret: at(8),
  });
  expect(effects).toEqual([
    { kind: "cancelPendingSave" },
    { kind: "discardUnsaved", id: eggs.id },
    {
      kind: "write",
      write: { kind: "merge", id: eggs.id, intoId: milk.id, text: " and eggs" },
      shown: [{ kind: "text", id: milk.id, text: "buy milk and eggs" }],
    },
  ]);
});

test("joining the row below keeps the text as typed and leaves the caret where the two meet", () => {
  const { state, effects } = after([
    openMilk,
    { kind: "type", text: "buy oat milk, " },
    { kind: "mergeNext", id: milk.id },
  ]);

  expect(state).toEqual({
    mode: "editing",
    id: milk.id,
    text: "buy oat milk, eggs",
    caret: at(14),
  });
  expect(effects).toEqual([
    { kind: "cancelPendingSave" },
    { kind: "discardUnsaved", id: eggs.id },
    {
      kind: "write",
      write: { kind: "mergeNext", id: milk.id, nextId: eggs.id, text: "buy oat milk, " },
      shown: [{ kind: "text", id: milk.id, text: "buy oat milk, eggs" }],
    },
  ]);
});

test("rows join only within a day, and a row with rows under it is never joined onto another", () => {
  const child = note("child", "child");
  const context = () => editorOver([tree(milk), tree(eggs, [tree(child)]), tree(walk)]);
  const openWalk: EntryCommand = { kind: "open", id: walk.id, caret: at(0) };
  const nothing = (commands: EntryCommand[]) => {
    const opened = after(commands.slice(0, -1), context());
    const step = applyCommand(opened.state, commands.at(-1)!, context());
    expect(step).toEqual({ state: opened.state, effects: [] });
  };

  // The day's heading stands between walk and the day before.
  nothing([openWalk, { kind: "mergePrevious", id: walk.id }]);
  // eggs has a child, which joining would strand, from above or below.
  nothing([openEggs, { kind: "mergePrevious", id: eggs.id }]);
  nothing([openMilk, { kind: "mergeNext", id: milk.id }]);
  // The last row of a day has none below to join.
  nothing([
    { kind: "open", id: child.id, caret: at(0) },
    { kind: "mergeNext", id: child.id },
  ]);
});

test("an arrow off a row's edge opens the next row down the page, the caret keeping its place across", () => {
  const down = after([openMilk, { kind: "step", id: milk.id, direction: 1, leftPx: 120 }]);
  expect(down.state).toEqual({
    mode: "editing",
    id: eggs.id,
    text: "eggs",
    caret: { kind: "column", leftPx: 120, line: "first" },
  });

  // From the day's last row it carries on into the next day, and back up onto a last line.
  const openCall: EntryCommand = { kind: "open", id: call.id, caret: at(0) };
  const across = after([openCall, { kind: "step", id: call.id, direction: 1, leftPx: 0 }]);
  expect(across.state).toMatchObject({ id: walk.id });
  const back = after([openEggs, { kind: "step", id: eggs.id, direction: -1, leftPx: 40 }]);
  expect(back.state).toMatchObject({ id: milk.id, caret: { line: "last" } });

  // At the top of the page there is nowhere to go, and the press is the textarea's.
  const top = after([openMilk]);
  const stuck = applyCommand(
    top.state,
    { kind: "step", id: milk.id, direction: -1, leftPx: 0 },
    dayEditor(),
  );
  expect(stuck).toEqual({ state: top.state, effects: [] });
});

test("← and → past an end of the text land at the end of the row above or the start of the row below", () => {
  const left = after([openEggs, { kind: "stepOver", id: eggs.id, direction: -1 }]);
  expect(left.state).toMatchObject({ id: milk.id, caret: at(8) });
  const right = after([openMilk, { kind: "stepOver", id: milk.id, direction: 1 }]);
  expect(right.state).toMatchObject({ id: eggs.id, caret: at(0) });
});

test("text the row rewrote, as a paste within one line, is saved like typing and takes the caret it names", () => {
  const { state, effects } = after([
    openMilk,
    { kind: "retype", text: "buy oat milk", caretOffset: 7 },
  ]);

  expect(state).toEqual({ mode: "editing", id: milk.id, text: "buy oat milk", caret: at(7) });
  expect(effects).toEqual([{ kind: "saveTextSoon", id: milk.id, text: "buy oat milk" }]);
});

test("a row's unmounted caret is kept for the row that replaces it", () => {
  const { state } = after([openMilk, { kind: "keepCaret", id: milk.id, caretOffset: 6 }]);
  expect(state).toMatchObject({ id: milk.id, caret: at(6) });
});

test("converting the open row carries its text as typed", () => {
  const typed = after([
    openMilk,
    { kind: "type", text: "buy oat milk" },
    { kind: "setKind", id: milk.id, entryKind: "task" },
  ]);
  expect(typed.effects.at(-1)).toMatchObject({
    write: {
      kind: "update",
      id: milk.id,
      text: "buy oat milk",
      change: { kind: "setKind", entryKind: "task" },
    },
    shown: [{ content: { kind: "task", text: "buy oat milk", status: "incomplete" } }],
  });
});

test("a status set on a task that isn't open is written alone, and leaves the pending save", () => {
  const { state, effects } = after([
    openMilk,
    { kind: "type", text: "buy oat milk" },
    { kind: "setStatus", id: call.id, status: "complete" },
  ]);

  expect(state).toMatchObject({ mode: "editing", id: milk.id });
  expect(effects).toMatchObject([
    {
      kind: "write",
      write: {
        kind: "update",
        id: call.id,
        text: null,
        change: { kind: "setStatus", status: "complete" },
      },
      shown: [{ content: { kind: "task", text: "call the vet", status: "complete" } }],
    },
  ]);
});

test("a command for an entry the editor isn't showing, or for a row that isn't the open one, does nothing", () => {
  const gone = entryID("gone");
  const opened = after([openMilk]);

  for (const command of [
    { kind: "open", id: gone, caret: at(0) },
    { kind: "mergePrevious", id: eggs.id },
    { kind: "setStatus", id: gone, status: "complete" },
    { kind: "delete", id: eggs.id },
    { kind: "selectFrom", id: eggs.id, toward: 1 },
    { kind: "moveSelection", direction: 1, extend: false },
  ] satisfies EntryCommand[]) {
    expect(applyCommand(opened.state, command, dayEditor())).toEqual({
      state: opened.state,
      effects: [],
    });
  }
});

test("deleting the open row flushes its pending save first, in case the delete is refused", () => {
  const { state, effects } = after([openMilk, { kind: "delete", id: milk.id }]);

  expect(state).toEqual(IDLE);
  expect(effects).toEqual([
    { kind: "flushPendingSave" },
    { kind: "discardUnsaved", id: milk.id },
    { kind: "write", write: { kind: "deleteEntry", id: milk.id }, shown: [] },
  ]);
});

test("a row does only what its place allows: no delete or fold without the rows for it, no nesting past the limit", () => {
  const child = note("child", "child");
  const grandchild = note("grandchild", "grandchild");
  const context = () =>
    editorOver([tree(milk, [tree(child, [tree(grandchild)])]), tree(eggs), tree(call)]);
  const does = (commands: EntryCommand[]) => {
    const before = after(commands.slice(0, -1), context());
    return applyCommand(before.state, commands.at(-1)!, context()).effects.length > 0;
  };

  // There's no undo, so a row with rows under it can't be deleted in one press.
  expect(does([openMilk, { kind: "delete", id: milk.id }])).toBe(false);
  // Only a row with rows under it folds, and only to a state it isn't in.
  expect(does([{ kind: "setCollapsed", id: eggs.id, collapsed: true }])).toBe(false);
  expect(does([{ kind: "setCollapsed", id: milk.id, collapsed: false }])).toBe(false);
  expect(does([{ kind: "setCollapsed", id: milk.id, collapsed: true }])).toBe(true);
  // The first of a list has no row to nest under, and the third level is the last.
  expect(does([{ kind: "indent", id: milk.id }])).toBe(false);
  expect(does([{ kind: "indent", id: eggs.id }])).toBe(true);
  expect(does([{ kind: "outdent", id: eggs.id }])).toBe(false);
  expect(does([{ kind: "outdent", id: grandchild.id }])).toBe(true);
  // Only a top-level entry is pinned.
  expect(does([{ kind: "setPinned", id: child.id, pinned: true }])).toBe(false);
  expect(does([{ kind: "setPinned", id: milk.id, pinned: true }])).toBe(true);
});

test("nesting a row shows it last under the row above; lifting it out, right after its parent", () => {
  const first = note("first", "first");
  const second = note("second", "second");
  const child = note("child", "child");
  const context = editorOver([tree(first, [tree(child)]), tree(second)]);

  const nested = applyCommand(IDLE, { kind: "indent", id: second.id }, context);
  expect(nested.effects).toEqual([
    {
      kind: "move",
      write: "indent",
      shown: { id: second.id, parentId: first.id, position: { kind: "end" } },
    },
  ]);

  const lifted = applyCommand(IDLE, { kind: "outdent", id: child.id }, context);
  expect(lifted.effects).toEqual([
    {
      kind: "move",
      write: "outdent",
      shown: { id: child.id, parentId: null, position: { kind: "after", entryId: first.id } },
    },
  ]);
});

test("nesting a row the editor isn't showing is left to the write to decide", () => {
  const { effects } = after([{ kind: "indent", id: entryID("gone") }]);

  expect(effects).toEqual([
    { kind: "write", write: { kind: "indent", id: entryID("gone") }, shown: [] },
  ]);
});

test("Escape leaves the row selected, keeping what was typed; a blank row just closes", () => {
  const selected = after([
    openMilk,
    { kind: "type", text: "buy oat milk" },
    { kind: "selectFrom", id: milk.id, toward: 0 },
  ]);
  expect(selected.state).toEqual({ mode: "selecting", anchorId: milk.id, headId: milk.id });
  expect(selected.effects).toMatchObject([
    { kind: "cancelPendingSave" },
    { kind: "write", write: { kind: "update", id: milk.id, text: "buy oat milk" } },
  ]);

  const blank = after([
    openMilk,
    { kind: "type", text: " " },
    { kind: "selectFrom", id: milk.id, toward: 0 },
  ]);
  expect(blank.state).toEqual(IDLE);
  expect(blank.effects.at(-1)).toMatchObject({ write: { kind: "deleteEmpty", id: milk.id } });
});

test("selecting past a row's text takes the row beyond it, but never a row left blank", () => {
  const down = after([openMilk, { kind: "selectFrom", id: milk.id, toward: 1 }]);
  expect(down.state).toEqual({ mode: "selecting", anchorId: milk.id, headId: eggs.id });

  // A blank row is deleted as it closes, so only the row beyond it is selected.
  const fromBlank = after([
    openEggs,
    { kind: "type", text: "" },
    { kind: "selectFrom", id: eggs.id, toward: -1 },
  ]);
  expect(fromBlank.state).toEqual({ mode: "selecting", anchorId: milk.id, headId: milk.id });
});

test("the arrows move a selection's far end, across days, and Shift takes the rows between", () => {
  const moves = (commands: EntryCommand[]) => after([openEggs, ...commands]).state;
  const select: EntryCommand = { kind: "selectFrom", id: eggs.id, toward: 0 };
  const extend = (direction: 1 | -1): EntryCommand => ({
    kind: "moveSelection",
    direction,
    extend: true,
  });

  expect(moves([select, extend(1), extend(1)])).toEqual({
    mode: "selecting",
    anchorId: eggs.id,
    headId: walk.id,
  });
  // Back past the anchor, the selection turns over and grows the other way.
  expect(moves([select, extend(1), extend(-1), extend(-1)])).toEqual({
    mode: "selecting",
    anchorId: eggs.id,
    headId: milk.id,
  });
  // Without Shift the selection is the one row moved to.
  expect(
    moves([select, extend(1), { kind: "moveSelection", direction: 1, extend: false }]),
  ).toEqual({
    mode: "selecting",
    anchorId: walk.id,
    headId: walk.id,
  });
});

test("⌘A again selects the day, from an open row or from a selection, and Enter opens the far end", () => {
  const fromRow = after([openEggs, { kind: "selectDay" }]);
  expect(fromRow.state).toEqual({ mode: "selecting", anchorId: milk.id, headId: call.id });

  const fromSelection = after([
    openEggs,
    { kind: "selectFrom", id: eggs.id, toward: 0 },
    { kind: "selectDay" },
    { kind: "openSelected" },
  ]);
  expect(fromSelection.state).toEqual({
    mode: "editing",
    id: call.id,
    text: "call the vet",
    caret: at(12),
  });
});

test("deleting the selected rows is one write of the rows between its ends, and drops the selection", () => {
  const { state, effects } = after([
    openMilk,
    { kind: "selectFrom", id: milk.id, toward: 1 },
    { kind: "moveSelection", direction: 1, extend: true },
    { kind: "deleteSelected" },
  ]);

  expect(state).toEqual(IDLE);
  expect(effects.at(-1)).toEqual({
    kind: "write",
    write: { kind: "deleteEntries", ids: [milk.id, eggs.id, call.id] },
    shown: [],
  });
});

test("a selection whose far end is gone, deleted elsewhere, is dropped by the next key", () => {
  const selected = after([openMilk, { kind: "selectFrom", id: milk.id, toward: 1 }]);
  const withoutEggs = editorOver([tree(milk), tree(call)]);

  const { state } = applyCommand(
    selected.state,
    { kind: "moveSelection", direction: 1, extend: true },
    withoutEggs,
  );

  expect(state).toEqual(IDLE);
});

test("Tab and Shift+Tab move the selected rows together, or none of them if any can't", () => {
  const child = note("child", "child");
  const context = () => editorOver([tree(milk, [tree(child)]), tree(eggs), tree(call), tree(walk)]);
  const writes = (anchor: Entry, extensions: number, direction: "in" | "out") => {
    const commands: EntryCommand[] = [
      { kind: "open", id: anchor.id, caret: at(0) },
      { kind: "selectFrom", id: anchor.id, toward: 0 },
      ...Array.from({ length: extensions }, (): EntryCommand => ({
        kind: "moveSelection",
        direction: 1,
        extend: true,
      })),
      { kind: "nestSelected", direction },
    ];
    return after(commands, context()).effects.map(
      (effect) => effect.kind === "write" && effect.write,
    );
  };

  // eggs and call nest under milk, in order; a child goes with its selected parent.
  expect(writes(eggs, 1, "in")).toEqual([
    { kind: "indent", id: eggs.id },
    { kind: "indent", id: call.id },
  ]);
  // walk is first in its day, with no row to nest under, so call stays too.
  expect(writes(call, 1, "in")).toEqual([]);
  // milk is first in its list; its child is selected with it and isn't moved apart.
  expect(writes(milk, 1, "in")).toEqual([]);
  // Lifting out goes last row first, since each lands right after its parent.
  expect(writes(child, 0, "out")).toEqual([{ kind: "outdent", id: child.id }]);
  expect(writes(child, 1, "out")).toEqual([]);
});

test("an update changes what is stored at the time, so a status set elsewhere is kept", async () => {
  const space = await openTestNotebook();
  const actions = createEntryActions(space);
  const stored = { ...task("unused", "call the vet", "complete"), id: nextEntryID() };
  await insertAll(space, [stored]);

  await runWrite(actions, {
    kind: "update",
    id: stored.id,
    text: "call the vet today",
    change: null,
  });
  expect(await space.get("entries", stored.id)).toMatchObject({
    text: "call the vet today",
    status: "complete",
  });

  await runWrite(actions, {
    kind: "update",
    id: stored.id,
    text: "call",
    change: { kind: "setStatus", status: "cancelled" },
  });
  expect(await space.get("entries", stored.id)).toMatchObject({
    text: "call",
    status: "cancelled",
  });
  await space.close();
});
