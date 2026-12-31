import { expect, test } from "bun:test";
import { applyCommand, IDLE, selectionOf } from "../src/libs/entries/entry-commands";
import type {
  EditorContext,
  EditorState,
  Effect,
  EntryCommand,
} from "../src/libs/entries/entry-commands";
import { visibleRows } from "../src/libs/entries/visible-rows";
import type { EntryNode } from "../src/libs/entries/entry-model";
import type { Entry } from "../src/libs/entries/entry-schema";
import {
  dayKey,
  insertAll,
  nextEntryID,
  notebookActions,
  openTestNotebook,
  placement,
} from "./testing";

let made = 0;

function note(id: string, text: string): Entry {
  made += 1;
  return {
    ...placement({ id, sortKey: `a${String(made).padStart(3, "0")}` }),
    text,
    kind: "note",
    status: null,
  };
}

function task(id: string, text: string, status: "incomplete" | "complete"): Entry {
  return { ...note(id, text), kind: "task", status };
}

function tree(entry: Entry, children: EntryNode[] = []): EntryNode {
  return {
    ...entry,
    children: children.map((child) => ({ ...child, parentId: entry.id })),
  };
}

const milk = note("milk", "buy milk");
const eggs = note("eggs", "eggs");
const call = task("call", "call the vet", "incomplete");
const walk = { ...note("walk", "walk"), date: dayKey("2026-09-02") };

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
      return `new-${created}`;
    },
    entries,
    rows: visibleRows(nodes),
  };
}

const dayEditor = () => editorOver([milk, eggs, call, walk].map((entry) => tree(entry)));

function after(commands: EntryCommand[], context = dayEditor()) {
  let state: EditorState = IDLE;
  let effects: Effect[] = [];
  for (const command of commands) ({ state, effects } = applyCommand(state, command, context));
  return { state, effects };
}

const at = (offset: number) => ({ kind: "range", start: offset, end: offset }) as const;
const typeIn = (row: Entry, text: string): EntryCommand => ({
  kind: "type",
  id: row.id,
  text,
  caret: at(text.length),
});
const openMilk: EntryCommand = { kind: "open", id: milk.id, caret: at(3) };
const openEggs: EntryCommand = { kind: "open", id: eggs.id, caret: at(0) };
const day = new Date(2026, 8, 1);

test("typing changes the open row's text and saves it once typing pauses", () => {
  const { state, effects } = after([openMilk, typeIn(milk, "buy oat milk")]);

  expect(state).toEqual({ mode: "editing", id: milk.id, text: "buy oat milk", caret: at(12) });
  expect(effects).toEqual([{ kind: "saveTextSoon", id: milk.id, text: { text: "buy oat milk" } }]);
});

test("closing a row writes its text trimmed, in place of the pending save", () => {
  const { state, effects } = after([openMilk, typeIn(milk, "  buy oat milk "), { kind: "commit" }]);

  expect(state).toEqual(IDLE);
  expect(effects).toEqual([
    { kind: "cancelPendingSave" },
    {
      kind: "write",
      write: { kind: "update", id: milk.id, text: { text: "buy oat milk" }, change: null },
      shown: [{ kind: "text", id: milk.id, text: "buy oat milk" }],
    },
  ]);
});

test("closing a row left blank deletes it, and the row standing in for it", () => {
  const { effects } = after([openMilk, typeIn(milk, "  "), { kind: "commit" }]);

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
  const { state, effects } = after([openMilk, { kind: "add", date: day }]);

  const id = "new-1";
  const content = { kind: "note", text: "", status: null } as const;
  const position = { kind: "end" } as const;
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

test("adding an event files its title at the end of the day and opens a note nested under it", async () => {
  const space = await openTestNotebook();
  const actions = notebookActions(space);
  await insertAll(space, [milk]);
  const context = { ...dayEditor(), newId: nextEntryID };

  const { state, effects } = applyCommand(
    { mode: "editing", id: milk.id, text: "buy oat milk", caret: at(0) },
    { kind: "addEventNote", date: day, title: "Design review" },
    context,
  );
  await Promise.all(
    effects.flatMap((effect) =>
      effect.kind === "write" ? [actions.writeEntries(effect.write)] : [],
    ),
  );

  const stored = await space.query("entries");
  const event = stored.find((entry) => entry.text === "Design review");
  const blank = stored.find((entry) => entry.text === "");
  expect(event).toMatchObject({ kind: "note", parentId: null, date: milk.date });
  expect(event!.sortKey > milk.sortKey).toBe(true);
  expect(blank).toMatchObject({ kind: "note", parentId: event!.id, date: milk.date });
  expect(stored.find((entry) => entry.id === milk.id)?.text).toBe("buy oat milk");
  expect(state).toEqual({ mode: "editing", id: blank!.id, text: "", caret: at(0) });
  await space.close();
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
      keep: { text: "buy", task: null },
      rows: [
        { text: "milk", task: null, depth: 0 },
        { text: "eggs", task: null, depth: 0 },
      ],
      caretOffset: 2,
    },
  ]);

  const first = "new-1";
  const second = "new-2";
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
      keep: { text: "shop", task: "incomplete" },
      rows: [
        { text: "dairy", task: null, depth: 1 },
        { text: "after", task: "complete", depth: 0 },
        { text: "under after", task: null, depth: 1 },
      ],
      caretOffset: 0,
    },
  ]);

  const [dairy, afterId, under] = ["new-1", "new-2", "new-3"];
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
    typeIn(eggs, " and eggs"),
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
      write: { kind: "merge", id: eggs.id, intoId: milk.id, text: { text: " and eggs" } },
      shown: [{ kind: "text", id: milk.id, text: "buy milk and eggs" }],
    },
  ]);
});

test("joining the row below keeps the text as typed and leaves the caret where the two meet", () => {
  const { state, effects } = after([
    openMilk,
    typeIn(milk, "buy oat milk, "),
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
      write: { kind: "mergeNext", id: milk.id, nextId: eggs.id, text: { text: "buy oat milk, " } },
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

  nothing([openWalk, { kind: "mergePrevious", id: walk.id }]);
  nothing([openEggs, { kind: "mergePrevious", id: eggs.id }]);
  nothing([openMilk, { kind: "mergeNext", id: milk.id }]);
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

  const openCall: EntryCommand = { kind: "open", id: call.id, caret: at(0) };
  const across = after([openCall, { kind: "step", id: call.id, direction: 1, leftPx: 0 }]);
  expect(across.state).toMatchObject({ id: walk.id });
  const back = after([openEggs, { kind: "step", id: eggs.id, direction: -1, leftPx: 40 }]);
  expect(back.state).toMatchObject({ id: milk.id, caret: { line: "last" } });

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

test("the open row's caret follows it, and what a row no longer open reports is ignored", () => {
  const moved = after([openMilk, { kind: "moveCaret", id: milk.id, caret: at(6) }]);
  expect(moved).toMatchObject({ state: { id: milk.id, caret: at(6) }, effects: [] });
  const late: EntryCommand[] = [
    { kind: "moveCaret", id: milk.id, caret: at(6) },
    typeIn(milk, "buy oat milk"),
    { kind: "blur", id: milk.id },
  ];
  expect(after([openEggs, ...late]).state).toMatchObject({ id: eggs.id, caret: at(0) });
});

test("converting the open row carries its text as typed", () => {
  const typed = after([
    openMilk,
    typeIn(milk, "buy oat milk"),
    { kind: "setKind", id: milk.id, entryKind: "task" },
  ]);
  expect(typed.effects.at(-1)).toMatchObject({
    write: {
      kind: "update",
      id: milk.id,
      text: { text: "buy oat milk" },
      change: { kind: "setKind", entryKind: "task" },
    },
    shown: [{ content: { kind: "task", text: "buy oat milk", status: "incomplete" } }],
  });
});

test("a status set on a task that isn't open is written alone, and leaves the pending save", () => {
  const { state, effects } = after([
    openMilk,
    typeIn(milk, "buy oat milk"),
    { kind: "toggleStatus", id: call.id },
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
  const gone = "gone";
  const opened = after([openMilk]);

  for (const command of [
    { kind: "open", id: gone, caret: at(0) },
    { kind: "mergePrevious", id: eggs.id },
    { kind: "toggleStatus", id: gone },
    { kind: "selectFrom", id: eggs.id, toward: 1 },
    { kind: "moveSelection", direction: 1, extend: false },
  ] satisfies EntryCommand[]) {
    expect(applyCommand(opened.state, command, dayEditor())).toEqual({
      state: opened.state,
      effects: [],
    });
  }
});

test("a row does only what its place allows: no fold without rows under it, no nesting past the limit", () => {
  const child = note("child", "child");
  const grandchild = note("grandchild", "grandchild");
  const context = () =>
    editorOver([tree(milk, [tree(child, [tree(grandchild)])]), tree(eggs), tree(call)]);
  const does = (commands: EntryCommand[]) => {
    const before = after(commands.slice(0, -1), context());
    return applyCommand(before.state, commands.at(-1)!, context()).effects.length > 0;
  };

  expect(does([{ kind: "setCollapsed", id: eggs.id, collapsed: true }])).toBe(false);
  expect(does([{ kind: "setCollapsed", id: milk.id, collapsed: false }])).toBe(false);
  expect(does([{ kind: "setCollapsed", id: milk.id, collapsed: true }])).toBe(true);
  expect(does([{ kind: "indent", id: milk.id }])).toBe(false);
  expect(does([{ kind: "indent", id: eggs.id }])).toBe(true);
  expect(does([{ kind: "outdent", id: eggs.id }])).toBe(false);
  expect(does([{ kind: "outdent", id: grandchild.id }])).toBe(true);
  expect(does([{ kind: "togglePinned", id: child.id }])).toBe(false);
  expect(does([{ kind: "togglePinned", id: milk.id }])).toBe(true);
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
  const { effects } = after([{ kind: "indent", id: "gone" }]);

  expect(effects).toEqual([{ kind: "write", write: { kind: "indent", id: "gone" }, shown: [] }]);
});

test("Escape leaves the row selected, keeping what was typed; a blank row just closes", () => {
  const selected = after([
    openMilk,
    typeIn(milk, "buy oat milk"),
    { kind: "selectFrom", id: milk.id, toward: 0 },
  ]);
  expect(selected.state).toMatchObject({ mode: "selecting", anchorId: milk.id, headId: milk.id });
  expect(selected.effects).toMatchObject([
    { kind: "cancelPendingSave" },
    { kind: "write", write: { kind: "update", id: milk.id, text: { text: "buy oat milk" } } },
  ]);

  const blank = after([
    openMilk,
    typeIn(milk, " "),
    { kind: "selectFrom", id: milk.id, toward: 0 },
  ]);
  expect(blank.state).toEqual(IDLE);
  expect(blank.effects.at(-1)).toMatchObject({ write: { kind: "deleteEmpty", id: milk.id } });
});

test("selecting past a row's text takes the row beyond it, but never a row left blank", () => {
  const down = after([openMilk, { kind: "selectFrom", id: milk.id, toward: 1 }]);
  expect(down.state).toMatchObject({ mode: "selecting", anchorId: milk.id, headId: eggs.id });

  const fromBlank = after([
    openEggs,
    typeIn(eggs, ""),
    { kind: "selectFrom", id: eggs.id, toward: -1 },
  ]);
  expect(fromBlank.state).toMatchObject({ mode: "selecting", anchorId: milk.id, headId: milk.id });
});

test("the arrows move a selection's far end, across days, and Shift takes the rows between", () => {
  const moves = (commands: EntryCommand[]) => after([openEggs, ...commands]).state;
  const select: EntryCommand = { kind: "selectFrom", id: eggs.id, toward: 0 };
  const extend = (direction: 1 | -1): EntryCommand => ({
    kind: "moveSelection",
    direction,
    extend: true,
  });

  expect(moves([select, extend(1), extend(1)])).toMatchObject({
    mode: "selecting",
    anchorId: eggs.id,
    headId: walk.id,
  });
  expect(moves([select, extend(1), extend(-1), extend(-1)])).toMatchObject({
    mode: "selecting",
    anchorId: eggs.id,
    headId: milk.id,
  });
  expect(
    moves([select, extend(1), { kind: "moveSelection", direction: 1, extend: false }]),
  ).toMatchObject({ mode: "selecting", anchorId: walk.id, headId: walk.id });
});

test("⌘A again selects the day, from an open row or from a selection, and Enter opens the far end", () => {
  const fromRow = after([openEggs, { kind: "selectDay" }]);
  expect(fromRow.state).toMatchObject({ mode: "selecting", anchorId: milk.id, headId: call.id });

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

test("deleting the selected rows is one write, and drops the selection", () => {
  const { state, effects } = after([
    openMilk,
    { kind: "selectFrom", id: milk.id, toward: 1 },
    { kind: "moveSelection", direction: 1, extend: true },
    { kind: "deleteSelected" },
  ]);

  expect(state).toEqual({ mode: "deleted", count: 3 });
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

  expect(writes(eggs, 1, "in")).toEqual([
    { kind: "nest", ids: [eggs.id, call.id], direction: "in" },
  ]);
  expect(writes(call, 1, "in")).toEqual([]);
  expect(writes(milk, 1, "in")).toEqual([]);
  expect(writes(child, 0, "out")).toEqual([{ kind: "nest", ids: [child.id], direction: "out" }]);
  expect(writes(child, 1, "out")).toEqual([]);
});

/** A trip with two rows under it, one with its own, and two rows after. */
const book = task("book", "book", "complete");
const seat = task("seat", "seat", "incomplete");
const pack = note("pack", "pack");
const tripDay = () =>
  editorOver([tree(milk, [tree(book, [tree(seat)]), tree(pack)]), tree(eggs), tree(call)]);
const toggle = (entry: Entry): EntryCommand => ({ kind: "toggleSelected", id: entry.id });
const selectedAfter = (commands: EntryCommand[], context = tripDay()) => {
  const selection = selectionOf(after(commands, tripDay()).state, context);
  return selection && [...selection.ids].toSorted();
};
const idsOf = (...entries: Entry[]) => entries.map((entry) => entry.id).toSorted();

test("selecting a row takes everything under it, and a second press lets it all go", () => {
  expect(selectedAfter([toggle(milk)])).toEqual(idsOf(milk, book, seat, pack));
  expect(selectedAfter([toggle(milk), toggle(call)])).toEqual(idsOf(milk, book, seat, pack, call));
  expect(selectedAfter([toggle(milk), toggle(call), toggle(milk)])).toEqual(idsOf(call));
  expect(selectedAfter([toggle(milk), toggle(milk)])).toBeNull();
});

test("letting go of a nested row lets go of the rows it is under, but not the ones beside it", () => {
  expect(selectedAfter([toggle(milk), toggle(seat)])).toEqual(idsOf(pack));
});

test("a Shift-click selects from the open row, or from the last row pressed", () => {
  const to = (entry: Entry): EntryCommand => ({ kind: "selectTo", id: entry.id });
  const openPack: EntryCommand = { kind: "open", id: pack.id, caret: at(0) };
  expect(selectedAfter([openPack, to(eggs)])).toEqual(idsOf(pack, eggs));
  expect(selectedAfter([toggle(call), to(eggs)])).toEqual(idsOf(eggs, call));
  expect(selectedAfter([to(eggs)])).toEqual(idsOf(eggs));
});

test("a selected row folded away or deleted elsewhere is no longer acted on", () => {
  const folded = editorOver([
    tree({ ...milk, collapsed: true }, [tree(book, [tree(seat)]), tree(pack)]),
    tree(eggs),
  ]);
  expect(selectedAfter([toggle(pack), toggle(eggs), toggle(call)], folded)).toEqual(idsOf(eggs));
});

test("ticking completes every selected task, and reopens them only once all are complete", () => {
  const ticked = (row: Entry) =>
    after([toggle(row), { kind: "tickSelected" }], tripDay()).effects.map(
      (effect) => effect.kind === "write" && effect.write,
    );
  const statusWrite = (entry: Entry, status: "complete" | "incomplete") => ({
    kind: "setStatuses" as const,
    ids: [entry.id],
    status,
  });

  expect(ticked(milk)).toEqual([statusWrite(seat, "complete")]);
  const allDone = editorOver([tree(book)]);
  expect(after([toggle(book), { kind: "tickSelected" }], allDone).effects).toMatchObject([
    { write: statusWrite(book, "incomplete") },
  ]);
  expect(ticked(pack)).toEqual([]);
});

test("top-level rows are pinned and moved to a day with what is under them; nested ones can't be", () => {
  const date = new Date(2026, 0, 9);
  const writes = (rows: Entry[], command: EntryCommand) =>
    after([...rows.map(toggle), command], tripDay()).effects.map(
      (effect) => effect.kind === "write" && effect.write,
    );

  expect(writes([milk, call], { kind: "moveSelectedToDay", date })).toEqual([
    { kind: "moveToDay", ids: [milk.id, call.id], date },
  ]);
  expect(writes([milk, call], { kind: "pinSelected" })).toEqual([
    { kind: "setPinned", ids: [milk.id, call.id], pinned: true },
  ]);
  expect(writes([pack, call], { kind: "moveSelectedToDay", date })).toEqual([]);
  expect(writes([pack, call], { kind: "pinSelected" })).toEqual([]);
});

test("deleting the open row takes the rows under it, and says how many until something else is done", () => {
  const context = tripDay();
  const deleted = after(
    [
      { kind: "open", id: milk.id, caret: at(0) },
      { kind: "deleteRow", id: milk.id },
    ],
    context,
  );
  const { write } = deleted.effects.at(-1) as Extract<Effect, { kind: "write" }>;
  if (write.kind !== "deleteEntries") throw new Error("Nothing was deleted");
  expect(write.ids[0]).toBe(milk.id);
  expect(write.ids.length).toBeGreaterThan(1);
  expect(deleted.state).toEqual({ mode: "deleted", count: write.ids.length });

  const closed = applyCommand(deleted.state, { kind: "blur", id: milk.id }, context);
  expect(closed.state).toBe(deleted.state);
  const undone = applyCommand(deleted.state, { kind: "undo" }, context);
  expect(undone).toEqual({ state: IDLE, effects: [{ kind: "undo", openId: null }] });
});

test("cancelling goes back to typing if that is where it was asked from, or else to the selection", () => {
  const cancel: EntryCommand = { kind: "cancelPrompt" };
  const fromTyping = after([openMilk, { kind: "askRowDate", id: milk.id }, cancel]);
  expect(fromTyping.state).toMatchObject({ mode: "editing", id: milk.id });

  const fromSelection = after([toggle(milk), { kind: "askDate" }, cancel]);
  expect(fromSelection.state).toMatchObject({ mode: "selecting", prompt: null });
});

test("a prompt goes with its rows when they are deleted elsewhere, and isn't asked of the next", () => {
  const asked = after([toggle(milk), { kind: "askDate" }]);
  const withoutMilk = editorOver([tree(eggs)]);
  expect(selectionOf(asked.state, withoutMilk)).toBeNull();

  const next = applyCommand(asked.state, toggle(eggs), withoutMilk);
  expect(selectionOf(next.state, withoutMilk)?.prompt).toBeNull();
});

test("a press on blank space adds a note, or only ends a selection", () => {
  const pressBlank: EntryCommand = { kind: "pressBlank", date: day };
  expect(after([pressBlank]).state).toMatchObject({ mode: "editing", id: "new-1" });
  expect(after([toggle(milk), pressBlank])).toEqual({ state: IDLE, effects: [] });
});

test("an update changes what is stored at the time, so a status set elsewhere is kept", async () => {
  const space = await openTestNotebook();
  const actions = notebookActions(space);
  const stored = { ...task("unused", "call the vet", "complete"), id: nextEntryID() };
  await insertAll(space, [stored]);

  await actions.writeEntries({
    kind: "update",
    id: stored.id,
    text: { text: "call the vet today" },
    change: null,
  });
  expect(await space.get("entries", stored.id)).toMatchObject({
    text: "call the vet today",
    status: "complete",
  });

  await actions.writeEntries({
    kind: "update",
    id: stored.id,
    text: { text: "call" },
    change: { kind: "setStatus", status: "incomplete" },
  });
  expect(await space.get("entries", stored.id)).toMatchObject({
    text: "call",
    status: "incomplete",
  });
  await space.close();
});

test("undoing in the open row puts back its text, with the caret where it differs", () => {
  const { state } = after([
    openMilk,
    typeIn(milk, "buy oat milk"),
    {
      kind: "showRestored",
      openId: milk.id,
      changes: [{ id: milk.id, before: { text: "buy oat milk" }, after: { text: "buy milk" } }],
    },
  ]);

  expect(state).toEqual({ mode: "editing", id: milk.id, text: "buy milk", caret: at(4) });
});

test("undoing formatting selects the words it was on", () => {
  const pieces = [{ text: "buy " }, { text: "oat", bold: true as const }, { text: " milk" }];
  const { state } = after([
    openMilk,
    { kind: "type", id: milk.id, text: "buy oat milk", pieces, caret: at(12) },
    {
      kind: "showRestored",
      openId: milk.id,
      changes: [
        {
          id: milk.id,
          before: { text: "buy oat milk", pieces },
          after: { text: "buy oat milk", pieces: null },
        },
      ],
    },
  ]);

  expect(state).toMatchObject({ text: "buy oat milk", caret: { start: 4, end: 7 } });
});

test("undoing a split closes the row it made and opens the one it came from where it was cut", () => {
  const { state, effects } = after([
    openEggs,
    {
      kind: "showRestored",
      openId: eggs.id,
      changes: [
        { id: milk.id, before: { text: "buy" }, after: { text: "buy milk" } },
        { id: eggs.id, before: { text: "eggs" }, after: null },
      ],
    },
  ]);

  expect(state).toEqual({ mode: "editing", id: milk.id, text: "buy milk", caret: at(3) });
  // Closing a row the ordinary way would write to it.
  expect(effects.map((effect) => effect.kind)).toEqual(["discardUnsaved", "discardUnsaved"]);
});

test("text typed while an undo was under way is kept", () => {
  const { state } = after([
    openMilk,
    typeIn(milk, "buy oat milk today"),
    {
      kind: "showRestored",
      openId: milk.id,
      changes: [{ id: milk.id, before: { text: "buy oat milk" }, after: { text: "buy milk" } }],
    },
  ]);

  expect(state).toMatchObject({ text: "buy oat milk today" });
});

test("an undo opens no row unless one was open", () => {
  const { state } = after([
    {
      kind: "showRestored",
      openId: null,
      changes: [{ id: "new-1", before: null, after: { text: "eggs" } }],
    },
  ]);

  expect(state).toEqual(IDLE);
});

test("a row an undo deletes still leads to the one it came from, having closed first", () => {
  const { state } = after([
    openEggs,
    { kind: "blur", id: eggs.id },
    {
      kind: "showRestored",
      openId: eggs.id,
      changes: [
        { id: milk.id, before: { text: "buy milk" }, after: { text: "buy milk" } },
        { id: eggs.id, before: { text: "" }, after: null },
      ],
    },
  ]);

  expect(state).toEqual({ mode: "editing", id: milk.id, text: "buy milk", caret: at(8) });
});
