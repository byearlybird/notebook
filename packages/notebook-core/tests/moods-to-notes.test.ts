import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { moodsToNotes } from "../src/entries/moods-to-notes";
import { dayKey, entryID, openTestNotebook } from "../src/testing";
import type { TestNotebook } from "../src/testing";

let space: TestNotebook;

beforeEach(async () => {
  space = await openTestNotebook();
});

afterEach(() => space.close());

function row(id: string, kind: string, status: string | null) {
  return {
    kind: "create" as const,
    collection: "entries",
    entityID: entryID(id),
    value: {
      id: entryID(id),
      createdAt: new Date(2026, 8, 1, 9).toISOString(),
      date: dayKey("2026-09-01"),
      sortKey: "a0",
      parentId: null,
      pinned: false,
      collapsed: false,
      kind,
      text: id,
      status,
    },
  };
}

test("moodsToNotes turns stored moods into notes, leaving notes and tasks alone", async () => {
  // Pulled changes aren't checked, so this stores a mood as earlier versions wrote one.
  await space.receive(
    row("tired", "mood", null),
    row("idea", "note", null),
    row("walk", "task", "incomplete"),
    // A kind this version doesn't know, as a later one might add.
    row("trip", "event", null),
  );

  await moodsToNotes(space);

  const kinds = Object.fromEntries(
    (await space.query("entries")).map(({ id, kind, text }) => [id, { kind, text }]),
  );
  expect(kinds).toEqual({
    tired: { kind: "note", text: "tired" },
    idea: { kind: "note", text: "idea" },
    walk: { kind: "task", text: "walk" },
    trip: { kind: "event", text: "trip" },
  });
});
