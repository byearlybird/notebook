import { expect, test } from "vite-plus/test";
import { applyCommand, INITIAL_EDITOR_STATE, runWrite } from "../src/editor/entry-commands";
import type {
  EditorContext,
  EditorState,
  Effect,
  EntryCommand,
} from "../src/editor/entry-commands";
import { createEntryActions } from "../src/entries/entry-actions";
import type { Entry } from "../src/entries/entry-schema";
import { dayKey, entryID, insertAll, nextEntryID, openTestNotebook } from "./testing";

function note(id: string, text: string): Entry {
  return {
    id: entryID(id),
    text,
    createdAt: "2026-09-01T10:00:00.000Z",
    date: dayKey("2026-09-01"),
    sortKey: "a0",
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

const milk = note("milk", "buy milk");
const eggs = note("eggs", "eggs");
const call = task("call", "call the vet", "incomplete");

/**
 * A day's editor showing milk, eggs and call, whose new entries get the ids
 * "new-1", "new-2", in the order made.
 */
function dayEditor(pinsNewRoots = false): EditorContext {
  let made = 0;
  return {
    pinsNewRoots,
    newId: () => {
      made += 1;
      return entryID(`new-${made}`);
    },
    entries: new Map([milk, eggs, call].map((entry) => [entry.id, entry])),
  };
}

/** Runs commands in order from a closed editor, returning the last step. */
function after(commands: EntryCommand[], context = dayEditor()) {
  let state: EditorState = INITIAL_EDITOR_STATE;
  let effects: Effect[] = [];
  for (const command of commands) ({ state, effects } = applyCommand(state, command, context));
  return { state, effects };
}

const openMilk: EntryCommand = { kind: "open", id: milk.id, caretOffset: 3 };
const day = new Date(2026, 8, 1);

test("typing changes the open row's text and saves it once typing pauses", () => {
  const { state, effects } = after([openMilk, { kind: "type", text: "buy oat milk" }]);

  expect(state.editing).toEqual({ id: milk.id, text: "buy oat milk", caretOffset: 3 });
  expect(effects).toEqual([{ kind: "saveTextSoon", id: milk.id, text: "buy oat milk" }]);
});

test("closing a row writes its text trimmed, in place of the pending save", () => {
  const { state, effects } = after([
    openMilk,
    { kind: "type", text: "  buy oat milk " },
    { kind: "commit" },
  ]);

  expect(state.editing).toBeNull();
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
  const opened = after([openMilk, { kind: "open", id: eggs.id, caretOffset: 0 }]);

  const { state, effects } = applyCommand(opened.state, { kind: "blur", id: milk.id }, dayEditor());

  expect(state.editing?.id).toBe(eggs.id);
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
  expect(state.editing).toEqual({ id, text: "", caretOffset: 0 });
  expect(effects.map((effect) => effect.kind)).toEqual(["cancelPendingSave", "write", "write"]);
  expect(effects.at(-1)).toEqual({
    kind: "write",
    write: { kind: "create", id, date: day, content, parentId: null, position, pinned: false },
    shown: [
      {
        kind: "content",
        id,
        content,
        filing: { date: dayKey("2026-09-01"), parentId: null, pinned: false, position },
      },
    ],
  });
});

test("a row added at the end is of the kind last chosen, and pinned in Pinned's editor", () => {
  const { effects } = after(
    [
      openMilk,
      { kind: "setKind", id: milk.id, entryKind: "task" },
      {
        kind: "add",
        date: day,
        parentId: null,
        entryKind: "lastChosen",
        position: { kind: "end" },
      },
    ],
    dayEditor(true),
  );

  expect(effects.at(-1)).toMatchObject({
    write: {
      kind: "create",
      content: { kind: "task", text: "", status: "incomplete" },
      position: { kind: "end" },
      pinned: true,
    },
  });
});

test("a split keeps one text, files the rest below in order, and opens the last part", () => {
  const { state, effects } = after([
    openMilk,
    { kind: "split", id: milk.id, keepText: "buy", partTexts: ["milk", "eggs"], caretOffset: 2 },
  ]);

  const first = entryID("new-1");
  const second = entryID("new-2");
  expect(state.editing).toEqual({ id: second, text: "eggs", caretOffset: 2 });
  const filing = { date: milk.date, parentId: null, pinned: false };
  expect(effects).toEqual([
    { kind: "cancelPendingSave" },
    {
      kind: "write",
      write: {
        kind: "split",
        id: milk.id,
        keepText: "buy",
        parts: [
          { id: first, content: { kind: "note", text: "milk", status: null } },
          { id: second, content: { kind: "note", text: "eggs", status: null } },
        ],
        pinned: false,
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

test("a split of a row that isn't the open one does nothing", () => {
  const { state, effects } = after([
    { kind: "split", id: milk.id, keepText: "buy", partTexts: ["milk"], caretOffset: 0 },
  ]);

  expect(state.editing).toBeNull();
  expect(effects).toEqual([]);
});

test("a merge joins the text as typed onto the row above, the caret where they meet", () => {
  const { state, effects } = after([
    openMilk,
    { kind: "type", text: " and milk" },
    { kind: "merge", id: milk.id, intoId: eggs.id },
  ]);

  expect(state.editing).toEqual({ id: eggs.id, text: "eggs and milk", caretOffset: 4 });
  expect(effects).toEqual([
    { kind: "cancelPendingSave" },
    { kind: "discardUnsaved", id: milk.id },
    {
      kind: "write",
      write: { kind: "merge", id: milk.id, intoId: eggs.id, text: " and milk" },
      shown: [{ kind: "text", id: eggs.id, text: "eggs and milk" }],
    },
  ]);
});

test("converting the open row carries its text as typed, or the text given in its place", () => {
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

  const prefixed = after([
    openMilk,
    { kind: "type", text: "[] buy milk" },
    { kind: "setKind", id: milk.id, entryKind: "task", text: "buy milk" },
  ]);
  expect(prefixed.state.editing?.text).toBe("buy milk");
  expect(prefixed.effects.at(-1)).toMatchObject({ write: { text: "buy milk" } });
});

test("a status set on a task that isn't open is written alone, and leaves the pending save", () => {
  const { state, effects } = after([
    openMilk,
    { kind: "type", text: "buy oat milk" },
    { kind: "setStatus", id: call.id, status: "complete" },
  ]);

  expect(state.editing?.id).toBe(milk.id);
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

test("a command for an entry the editor isn't showing, or a delete of a row that isn't open, does nothing", () => {
  const gone = entryID("gone");
  const opened = after([openMilk]);

  for (const command of [
    { kind: "open", id: gone, caretOffset: 0 },
    { kind: "merge", id: milk.id, intoId: gone },
    { kind: "setStatus", id: gone, status: "complete" },
    { kind: "delete", id: eggs.id },
  ] satisfies EntryCommand[]) {
    expect(applyCommand(opened.state, command, dayEditor())).toEqual({
      state: opened.state,
      effects: [],
    });
  }
});

test("deleting the open row flushes its pending save first, in case the delete is refused", () => {
  const { state, effects } = after([openMilk, { kind: "delete", id: milk.id }]);

  expect(state.editing).toBeNull();
  expect(effects).toEqual([
    { kind: "flushPendingSave" },
    { kind: "discardUnsaved", id: milk.id },
    { kind: "write", write: { kind: "deleteEntry", id: milk.id }, shown: [] },
  ]);
});

test("nesting a row shows it last under the row above; lifting it out, right after its parent", () => {
  const first = { ...note("first", "first"), sortKey: "a0" };
  const second = { ...note("second", "second"), sortKey: "a1" };
  const child = { ...note("child", "child"), parentId: first.id };
  const context = {
    ...dayEditor(),
    entries: new Map([first, second, child].map((entry) => [entry.id, entry])),
  };

  const nested = applyCommand(INITIAL_EDITOR_STATE, { kind: "indent", id: second.id }, context);
  expect(nested.effects).toEqual([
    {
      kind: "move",
      write: "indent",
      shown: { id: second.id, parentId: first.id, position: { kind: "end" } },
    },
  ]);

  const lifted = applyCommand(INITIAL_EDITOR_STATE, { kind: "outdent", id: child.id }, context);
  expect(lifted.effects).toEqual([
    {
      kind: "move",
      write: "outdent",
      shown: { id: child.id, parentId: null, position: { kind: "after", entryId: first.id } },
    },
  ]);
});

test("nesting a row with none above it in the editor is left to the write to decide", () => {
  const { effects } = after([{ kind: "indent", id: entryID("gone") }]);

  expect(effects).toEqual([
    { kind: "write", write: { kind: "indent", id: entryID("gone") }, shown: [] },
  ]);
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
