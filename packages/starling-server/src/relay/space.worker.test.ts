import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { expect, test, vi } from "vite-plus/test";
import { SpaceObject } from "./space";
import { parsePull, parsePush } from "@byearlybird/starling-protocol/sync";
import { valid } from "@byearlybird/starling-protocol/test-utils";

type SpaceStub = DurableObjectStub<SpaceObject>;
/** A new, empty space. */
const newSpace = (): SpaceStub => env.SPACES.getByName(crypto.randomUUID());
/** Pushes as a client does: through the parser, then to the space's object. */
const push = (space: SpaceStub, deviceID: unknown, mutations: unknown) =>
  space.push(valid(parsePush(deviceID, mutations)));
/** Reads a page as a client does, failing the test if the cursor is ahead of the log. */
async function readPage(space: SpaceStub, deviceID: unknown, after: unknown, limit?: unknown) {
  const result = await space.pull(valid(parsePull(deviceID, after, limit)));
  if (result.kind !== "page") throw new Error(`Expected a page, not ${result.kind}`);
  return result.page;
}
const envelope = (mutationID: number, payload = `payload-${mutationID}`) => ({
  mutationID,
  epoch: 1,
  format: 1,
  keyID: "key-1",
  payload,
});
/** An entry another device pushed, as a pull returns it. */
const entry = (seq: number, deviceID: string, mutationID: number) => ({
  kind: "entry",
  seq,
  deviceID,
  ...envelope(mutationID),
});

test("the relay never reads payload contents", async () => {
  const space = newSpace();
  // Not JSON, JSON that is not a mutation, and bytes that look like ciphertext.
  const payloads = ["\u0000not json {", JSON.stringify({ op: "explode" }), "q83vEjRWeJA=", ""];
  const parse = vi.spyOn(JSON, "parse");
  try {
    await push(
      space,
      "device",
      payloads.map((payload, index) => ({
        mutationID: index + 1,
        epoch: 1,
        format: 1,
        keyID: "key-7",
        payload,
      })),
    );
    const page = await readPage(space, "other", 0);
    expect(page.entries.map((entry) => "payload" in entry && entry.payload)).toEqual(payloads);
    for (const [argument] of parse.mock.calls) expect(payloads).not.toContain(argument);
  } finally {
    parse.mockRestore();
  }
});

test("the log can be read past entries too large to return in one page", async () => {
  const space = newSpace();
  // 40 MB of payloads: more than workerd returns from one call.
  for (let id = 1; id <= 40; id++) await push(space, "a", [envelope(id, "x".repeat(1_000_000))]);
  let page = await readPage(space, "b", 0);
  let read = page.entries.length;
  while (page.hasMore) {
    page = await readPage(space, "b", page.cursor);
    read += page.entries.length;
  }
  expect(read).toBe(40);
});

test("pushes append in order and skip repeated mutation IDs", async () => {
  const space = newSpace();
  expect(await push(space, "a", [envelope(1), envelope(2)])).toEqual({
    lastMutationID: 2,
    head: 2,
    appended: 2,
    epoch: 1,
  });
  expect(await push(space, "b", [envelope(1)])).toEqual({
    lastMutationID: 1,
    head: 3,
    appended: 1,
    epoch: 1,
  });
  expect(await push(space, "a", [envelope(2), envelope(3)])).toEqual({
    lastMutationID: 3,
    head: 4,
    appended: 1,
    epoch: 1,
  });
  const page = await readPage(space, "b", 0, 2);
  expect(page).toMatchObject({ from: 0, cursor: 2, hasMore: true });
  expect(page.entries).toEqual([entry(1, "a", 1), entry(2, "a", 2)]);
  // A device's own entries come back without payloads.
  expect((await readPage(space, "a", 0, 2)).entries).toEqual([
    { kind: "own-entry", seq: 1, deviceID: "a", mutationID: 1 },
    { kind: "own-entry", seq: 2, deviceID: "a", mutationID: 2 },
  ]);
  expect(await readPage(space, "b", 2)).toMatchObject({ cursor: 4, hasMore: false });
  expect(await space.pull(valid(parsePull("a", 5)))).toEqual({ kind: "cursor-ahead", head: 4 });
});

test("invalid pushes and pulls are refused before they reach a space", () => {
  for (const bad of [
    [envelope(2), envelope(2)],
    [envelope(0)],
    [{ ...envelope(5), payload: 1 }],
    [{ ...envelope(5), format: 0 }],
    [{ ...envelope(5), keyID: 3 }],
    [{ ...envelope(5), keyID: null }],
    [{ ...envelope(5), keyID: "" }],
    {},
  ]) {
    expect(parsePush("a", bad)).toMatchObject({ ok: false });
  }
  expect(parsePush("a", [envelope(2), envelope(2)])).toEqual({
    ok: false,
    error: { kind: "out-of-order", label: "mutation IDs" },
  });
  expect(parsePush("a", [{ ...envelope(5), keyID: "" }])).toEqual({
    ok: false,
    error: { kind: "unencrypted" },
  });
  expect(parsePush("", [envelope(5)])).toEqual({
    ok: false,
    error: { kind: "invalid", label: "device ID" },
  });
  expect(parsePush("a", [{ ...envelope(4), epoch: 0 }])).toEqual({
    ok: false,
    error: { kind: "too-small", label: "epoch", min: 1 },
  });
  expect(parsePush("c", [{ mutationID: 1, format: 1, keyID: "key-1", payload: "" }])).toMatchObject(
    { ok: false, error: { label: "epoch" } },
  );
  expect(parsePull("a", -1)).toMatchObject({ ok: false, error: { label: "cursor" } });
  expect(parsePull("a", 0, 0)).toMatchObject({ ok: false, error: { label: "limit" } });
  expect(parsePull("a", 0, 5000)).toEqual({
    ok: true,
    value: { deviceID: "a", after: 0, limit: 1000 },
  });
});

test("each space has its own log, starting empty at epoch one", async () => {
  const [first, second] = [newSpace(), newSpace()];
  expect(await push(first, "a", [envelope(1), { ...envelope(2), epoch: 2 }])).toEqual({
    lastMutationID: 2,
    head: 2,
    appended: 2,
    epoch: 2,
  });
  // The same device and mutation IDs start afresh in another space, at its own epoch.
  expect(await push(second, "a", [envelope(1)])).toEqual({
    lastMutationID: 1,
    head: 1,
    appended: 1,
    epoch: 1,
  });
  expect((await readPage(second, "b", 0)).entries).toEqual([entry(1, "a", 1)]);
  expect(await readPage(newSpace(), "b", 0)).toEqual({
    from: 0,
    cursor: 0,
    hasMore: false,
    epoch: 1,
    entries: [],
  });
});

test("the log persists when its object restarts, and a space of another schema version is rejected", async () => {
  const space = newSpace();
  await push(space, "a", [envelope(1), envelope(2)]);
  await evictDurableObject(space);
  expect(await push(space, "a", [envelope(2), envelope(3)])).toEqual({
    lastMutationID: 3,
    head: 3,
    appended: 1,
    epoch: 1,
  });
  expect(
    (await readPage(space, "b", 0)).entries.map((entry) => "payload" in entry && entry.payload),
  ).toEqual(["payload-1", "payload-2", "payload-3"]);

  await runInDurableObject(space, (_instance, state) => {
    state.storage.sql.exec("UPDATE relay_schema SET version = 99");
    expect(() => new SpaceObject(state, env)).toThrow("schema version 99");
  });
});

test("deleting a space removes its whole log", async () => {
  const space = newSpace();
  await push(space, "a", [envelope(1), envelope(2)]);
  await space.destroy();
  expect(await readPage(space, "b", 0)).toEqual({
    from: 0,
    cursor: 0,
    hasMore: false,
    epoch: 1,
    entries: [],
  });
  // The deletion lasts after a restart, and the empty space keeps working.
  await evictDurableObject(space);
  expect(await readPage(space, "b", 0)).toEqual({
    from: 0,
    cursor: 0,
    hasMore: false,
    epoch: 1,
    entries: [],
  });
  expect(await push(space, "a", [envelope(1)])).toEqual({
    lastMutationID: 1,
    head: 1,
    appended: 1,
    epoch: 1,
  });
});

test("epochs never decrease along the log, and older pushes are refused whole", async () => {
  const space = newSpace();
  const at = (mutationID: number, epoch: number) => ({ ...envelope(mutationID), epoch });
  expect(await push(space, "a", [at(1, 1), at(2, 2)])).toEqual({
    lastMutationID: 2,
    head: 2,
    appended: 2,
    epoch: 2,
  });
  // A device still on epoch 1 appends nothing and learns the epoch it needs.
  expect(await push(space, "b", [at(1, 2), at(2, 1)])).toEqual({
    lastMutationID: 0,
    head: 2,
    appended: 0,
    epoch: 2,
  });
  expect(await push(space, "b", [at(1, 1)])).toEqual({
    lastMutationID: 0,
    head: 2,
    appended: 0,
    epoch: 2,
  });
  // Entries the relay already holds are skipped, whatever epoch a retry carries.
  expect(await push(space, "a", [at(2, 1), at(3, 3)])).toEqual({
    lastMutationID: 3,
    head: 3,
    appended: 1,
    epoch: 3,
  });
  const page = await readPage(space, "b", 0);
  expect(page.epoch).toBe(3);
  expect(page.entries.map((entry) => "epoch" in entry && entry.epoch)).toEqual([1, 2, 3]);
});

test("a space from before compaction was removed opens once it drops compaction's tables, unless it compacted", async () => {
  const compactionTables = [
    "devices",
    "segments",
    "segment_parts",
    "segment_devices",
    "compaction_job",
    "compaction_uploads",
  ];
  const asVersionOne = (state: DurableObjectState) => {
    for (const table of compactionTables) state.storage.sql.exec(`CREATE TABLE ${table} (x)`);
    state.storage.sql.exec("UPDATE relay_schema SET version = 1");
  };
  const tables = (state: DurableObjectState) =>
    state.storage.sql
      .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .toArray()
      .map(({ name }) => name);

  const space = newSpace();
  await push(space, "a", [envelope(1)]);
  await runInDurableObject(space, (_instance, state) => {
    asVersionOne(state);
    new SpaceObject(state, env);
    expect(tables(state)).not.toContain("segments");
  });
  expect(await push(space, "a", [envelope(1), envelope(2)])).toMatchObject({
    lastMutationID: 2,
    head: 2,
  });

  const compacted = newSpace();
  await push(compacted, "a", [envelope(1)]);
  await runInDurableObject(compacted, (_instance, state) => {
    asVersionOne(state);
    state.storage.sql.exec("INSERT INTO segments (x) VALUES (1)");
    expect(() => new SpaceObject(state, env)).toThrow("compacted segments");
  });
});
