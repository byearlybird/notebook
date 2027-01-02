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
import { dayKey, placement } from "./testing";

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

const writesOf = (effects: Effect[]) =>
  effects.flatMap((effect) => (effect.kind === "write" ? [effect.write] : []));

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

test("closing a row writes its text trimmed in place of the pending save, or deletes the row if it was left blank", () => {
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
  const blank = after([openMilk, typeIn(milk, "  "), { kind: "commit" }]);

  expect(blank.effects).toEqual([
    { kind: "cancelPendingSave" },
    { kind: "discardUnsaved", id: milk.id },
    { kind: "write", write: { kind: "deleteEmpty", id: milk.id }, shown: [] },
  ]);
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

test("adding an event files its title at the end of the day and opens a note nested under it", () => {
  const { state, effects } = after([
    openMilk,
    { kind: "addEventNote", date: day, title: "Design review" },
  ]);

  const [eventId, noteId] = ["new-1", "new-2"];
  const end = { kind: "end" } as const;
  expect(state).toEqual({ mode: "editing", id: noteId, text: "", caret: at(0) });
  expect(writesOf(effects).slice(1)).toEqual([
    {
      kind: "create",
      id: eventId,
      date: day,
      content: { kind: "note", text: "Design review", status: null },
      parentId: null,
      position: end,
    },
    {
      kind: "create",
      id: noteId,
      date: day,
      content: { kind: "note", text: "", status: null },
      parentId: eventId,
      position: end,
    },
  ]);
});

test("a row added beside another takes its kind and list: below it, or above it after the sibling before", () => {
  const child = note("child", "child");
  const context = () => editorOver([tree(milk, [tree(child)]), tree(call)]);
  const created = (commands: EntryCommand[]) => {
    return writesOf(after(commands, context()).effects).at(-1);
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

test("an arrow off a row's edge opens the next row down the page: ↑ and ↓ keep the caret's place across, ← and → land at the nearer end", () => {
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
  const opened = after([openMilk, openEggs]);
  for (const report of late) {
    expect(applyCommand(opened.state, report, dayEditor())).toEqual({
      state: opened.state,
      effects: [],
    });
  }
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

test("a row folds only with rows under it, nests only within the limit, and lifts out or pins only where its depth allows", () => {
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

test("selecting the day takes all its rows, from an open row or from a selection, and opening the selection opens its far end", () => {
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
    return writesOf(after(commands, context()).effects);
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

test("selecting a row takes everything under it; letting it go lets go of all that and of the rows it is under", () => {
  expect(selectedAfter([toggle(milk)])).toEqual(idsOf(milk, book, seat, pack));
  expect(selectedAfter([toggle(milk), toggle(call)])).toEqual(idsOf(milk, book, seat, pack, call));
  expect(selectedAfter([toggle(milk), toggle(call), toggle(milk)])).toEqual(idsOf(call));
  expect(selectedAfter([toggle(milk), toggle(milk)])).toBeNull();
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
    writesOf(after([toggle(row), { kind: "tickSelected" }], tripDay()).effects);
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

test("selected rows are pinned and moved to a day by their outermost rows, which take what is under them", () => {
  const date = new Date(2026, 0, 9);
  const writes = (rows: Entry[], command: EntryCommand) =>
    writesOf(after([...rows.map(toggle), command], tripDay()).effects);

  expect(writes([milk, call], { kind: "moveSelectedToDay", date })).toEqual([
    { kind: "moveToDay", ids: [milk.id, call.id], date },
  ]);
  expect(writes([milk, call], { kind: "pinSelected" })).toEqual([
    { kind: "setPinned", ids: [milk.id, call.id], pinned: true },
  ]);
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
  expect(writesOf(deleted.effects).at(-1)).toEqual({
    kind: "deleteEntries",
    ids: [milk.id, book.id, seat.id, pack.id],
  });
  expect(deleted.state).toEqual({ mode: "deleted", count: 4 });

  const closed = applyCommand(deleted.state, { kind: "blur", id: milk.id }, context);
  expect(closed.state).toBe(deleted.state);
  const undone = applyCommand(deleted.state, { kind: "undo" }, context);
  expect(undone).toEqual({ state: IDLE, effects: [{ kind: "undo", openId: null }] });
});

test("a press on blank space adds a note, or only ends a selection", () => {
  const pressBlank: EntryCommand = { kind: "pressBlank", date: day };
  expect(after([pressBlank]).state).toMatchObject({ mode: "editing", id: "new-1" });
  expect(after([toggle(milk), pressBlank])).toEqual({ state: IDLE, effects: [] });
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
