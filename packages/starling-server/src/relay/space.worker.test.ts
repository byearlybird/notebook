import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { expect, test, vi } from "vite-plus/test";
import { SpaceObject } from "./space";
import { parsePull, parsePush } from "@byearlybird/starling-protocol/sync";
import { valid } from "@byearlybird/starling-protocol/test-utils";

// A space's object (docs/decisions/record-store.md), called as the Worker calls it, with input
// through the protocol's parsers first.

type SpaceStub = DurableObjectStub<SpaceObject>;
const newSpace = (): SpaceStub => env.SPACES.getByName(crypto.randomUUID());

type Pushed = { label: string; base: number; payload?: string };
/** A push of writes, or checks for records without a payload. */
function push(
  space: SpaceStub,
  deviceID: string,
  mutationID: number,
  records: Pushed[],
  epoch = 1,
) {
  const pushed = records.map(({ label, base, payload }) =>
    payload === undefined
      ? { kind: "check", label, base }
      : { kind: "write", label, base, format: 1, keyID: "key-1", payload },
  );
  return space.push(valid(parsePush({ deviceID, mutationID, epoch, records: pushed })));
}
async function readPage(space: SpaceStub, deviceID: string, after: number, limit?: number) {
  const result = await space.pull(valid(parsePull(deviceID, after, limit)));
  if (result.kind !== "page") throw new Error(`Expected a page, not ${result.kind}`);
  return result.page;
}
/** Each pulled record's label, version and payload. */
const rows = async (space: SpaceStub, after = 0) =>
  (await readPage(space, "observer", after)).records.map(({ label, version, payload }) => ({
    label,
    version,
    payload,
  }));

test("a push writes its records at consecutive versions, and a pull returns them with their writer", async () => {
  const space = newSpace();
  expect(
    await push(space, "a", 1, [
      { label: "r1", base: 0, payload: "one" },
      { label: "r2", base: 0, payload: "two" },
    ]),
  ).toEqual({ kind: "applied", head: 2 });

  const page = await readPage(space, "a", 0);
  expect(page).toMatchObject({ from: 0, cursor: 2, hasMore: false, epoch: 1, acknowledged: 1 });
  expect(page.records).toEqual([
    {
      label: "r1",
      version: 1,
      deviceID: "a",
      mutationID: 1,
      epoch: 1,
      format: 1,
      keyID: "key-1",
      payload: "one",
    },
    expect.objectContaining({ label: "r2", version: 2, payload: "two" }),
  ]);
  expect((await readPage(space, "b", 0)).acknowledged).toBe(0);
});

test("rewriting a record replaces its row, so the space holds one row per record", async () => {
  const space = newSpace();
  await push(space, "a", 1, [
    { label: "r1", base: 0, payload: "one" },
    { label: "r2", base: 0, payload: "two" },
  ]);
  await push(space, "b", 1, [{ label: "r1", base: 1, payload: "one again" }]);

  expect(await rows(space)).toEqual([
    { label: "r2", version: 2, payload: "two" },
    { label: "r1", version: 3, payload: "one again" },
  ]);
  expect(await rows(space, 2)).toEqual([{ label: "r1", version: 3, payload: "one again" }]);
});

test("a push naming a record past its base writes nothing, even for a record that only needed checking", async () => {
  const space = newSpace();
  await push(space, "a", 1, [
    { label: "r1", base: 0, payload: "one" },
    { label: "r2", base: 0, payload: "two" },
  ]);

  // r1 moved on to version 1, so the write to r3 must not land either.
  expect(
    await push(space, "b", 1, [
      { label: "r1", base: 0, payload: "stale" },
      { label: "r3", base: 0, payload: "three" },
    ]),
  ).toEqual({ kind: "stale" });
  expect(
    await push(space, "b", 1, [
      { label: "r2", base: 0 },
      { label: "r3", base: 0, payload: "x" },
    ]),
  ).toEqual({
    kind: "stale",
  });
  expect(await rows(space)).toEqual([
    { label: "r1", version: 1, payload: "one" },
    { label: "r2", version: 2, payload: "two" },
  ]);
  expect((await readPage(space, "b", 0)).acknowledged).toBe(0);

  // Checks that hold let the writes beside them land.
  expect(
    await push(space, "b", 1, [
      { label: "r2", base: 2 },
      { label: "r9", base: 0 },
      { label: "r3", base: 0, payload: "three" },
    ]),
  ).toEqual({ kind: "applied", head: 3 });
});

test("a retried push writes nothing, whatever its bases", async () => {
  const space = newSpace();
  await push(space, "a", 2, [{ label: "r1", base: 0, payload: "one" }]);
  await evictDurableObject(space);

  // The same push again, and an earlier one that arrives late.
  expect(await push(space, "a", 2, [{ label: "r1", base: 0, payload: "one" }])).toEqual({
    kind: "applied",
    head: 1,
  });
  expect(await push(space, "a", 1, [{ label: "r2", base: 0, payload: "late" }])).toEqual({
    kind: "applied",
    head: 1,
  });
  expect(await rows(space)).toEqual([{ label: "r1", version: 1, payload: "one" }]);
});

test("a push from an earlier epoch than the space's latest write is refused", async () => {
  const space = newSpace();
  await push(space, "a", 1, [{ label: "r1", base: 0, payload: "one" }], 2);
  expect(await push(space, "b", 1, [{ label: "r2", base: 0, payload: "old" }], 1)).toEqual({
    kind: "outdated",
    epoch: 2,
  });
  expect(await push(space, "b", 1, [{ label: "r2", base: 0, payload: "new" }], 3)).toEqual({
    kind: "applied",
    head: 2,
  });
  expect((await readPage(space, "b", 0)).epoch).toBe(3);
});

test("pages follow versions, stopping at their limit or their payload size", async () => {
  const space = newSpace();
  for (let i = 1; i <= 5; i++)
    await push(space, "a", i, [{ label: `r${i}`, base: 0, payload: `p${i}` }]);

  const first = await readPage(space, "b", 0, 2);
  expect(first).toMatchObject({ from: 0, cursor: 2, hasMore: true });
  const last = await readPage(space, "b", 4, 2);
  expect(last).toMatchObject({ from: 4, cursor: 5, hasMore: false });
  expect(await readPage(space, "b", 5)).toMatchObject({ cursor: 5, hasMore: false, records: [] });
  await expect(space.pull(valid(parsePull("b", 6)))).resolves.toEqual({
    kind: "cursor-ahead",
    head: 5,
  });

  // Payloads near the largest come a page each, but every one can be read.
  const large = newSpace();
  const big = "x".repeat(1_000_000);
  for (let i = 1; i <= 3; i++)
    await push(large, "a", i, [{ label: `r${i}`, base: 0, payload: big }]);
  const sizes = [];
  for (let after = 0, more = true; more;) {
    const page = await readPage(large, "b", after);
    sizes.push(page.records.length);
    after = page.cursor;
    more = page.hasMore;
  }
  expect(sizes).toEqual([2, 1]);
});

test("a space from before the record store starts empty, and one of an unknown schema version is rejected", async () => {
  for (const version of [1, 2, 3]) {
    const space = newSpace();
    await push(space, "a", 1, [{ label: "r1", base: 0, payload: "one" }]);
    await runInDurableObject(space, (_instance, state) => {
      // As those versions held it: a log, and compaction's tables in version 1.
      state.storage.sql.exec("CREATE TABLE log (seq INTEGER PRIMARY KEY, payload TEXT)");
      state.storage.sql.exec("INSERT INTO log VALUES (1, 'old')");
      if (version === 1) state.storage.sql.exec("CREATE TABLE segments (x)");
      state.storage.sql.exec("UPDATE relay_schema SET version = ?", version);
      new SpaceObject(state, env);
      const tables = state.storage.sql
        .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
        .toArray()
        .map(({ name }) => name);
      expect(tables).not.toContain("log");
      expect(tables).not.toContain("segments");
    });
    expect(await rows(space)).toEqual([]);
    expect((await readPage(space, "a", 0)).acknowledged).toBe(0);
    expect(await push(space, "a", 1, [{ label: "r1", base: 0, payload: "again" }])).toEqual({
      kind: "applied",
      head: 1,
    });
  }

  const space = newSpace();
  await push(space, "a", 1, [{ label: "r1", base: 0, payload: "one" }]);
  await evictDurableObject(space);
  expect(await rows(space)).toEqual([{ label: "r1", version: 1, payload: "one" }]);
  await runInDurableObject(space, (_instance, state) => {
    state.storage.sql.exec("UPDATE relay_schema SET version = 99");
    expect(() => new SpaceObject(state, env)).toThrow("schema version 99");
  });
});

test("each space has its own records, devices and epoch, starting empty at epoch one", async () => {
  const [first, second] = [newSpace(), newSpace()];
  await push(first, "a", 1, [{ label: "r1", base: 0, payload: "one" }], 2);
  // The same device, mutation ID and label start afresh in another space, at its own epoch.
  expect(await push(second, "a", 1, [{ label: "r1", base: 0, payload: "other" }])).toEqual({
    kind: "applied",
    head: 1,
  });
  expect(await readPage(second, "b", 0)).toMatchObject({ epoch: 1, cursor: 1 });
  expect(await readPage(newSpace(), "b", 0)).toEqual({
    from: 0,
    cursor: 0,
    hasMore: false,
    epoch: 1,
    acknowledged: 0,
    records: [],
  });
});

test("deleting a space removes its records, lastingly, and the empty space keeps working", async () => {
  const space = newSpace();
  await push(space, "a", 1, [{ label: "r1", base: 0, payload: "one" }]);
  await space.destroy();
  await evictDurableObject(space);
  expect(await readPage(space, "a", 0)).toMatchObject({ cursor: 0, acknowledged: 0, records: [] });
  expect(await push(space, "a", 1, [{ label: "r1", base: 0, payload: "again" }])).toEqual({
    kind: "applied",
    head: 1,
  });
});

test("the relay never reads payload contents", async () => {
  const space = newSpace();
  // Not JSON, JSON that is not a record, and bytes that look like ciphertext.
  const payloads = ["\u0000not json {", JSON.stringify({ op: "explode" }), "q83vEjRWeJA="];
  const parse = vi.spyOn(JSON, "parse");
  try {
    await push(
      space,
      "device",
      1,
      payloads.map((payload, index) => ({ label: `r${index}`, base: 0, payload })),
    );
    expect((await rows(space)).map(({ payload }) => payload)).toEqual(payloads);
    for (const [argument] of parse.mock.calls) expect(payloads).not.toContain(argument);
  } finally {
    parse.mockRestore();
  }
});

test("invalid pushes and pulls are refused before they reach a space", () => {
  const write = { kind: "write", label: "r1", base: 0, format: 1, keyID: "key-1", payload: "x" };
  const body = (fields: Record<string, unknown>) => ({
    deviceID: "a",
    mutationID: 1,
    epoch: 1,
    records: [write],
    ...fields,
  });
  for (const bad of [
    { deviceID: "" },
    { mutationID: 0 },
    { epoch: 0 },
    { records: [] },
    { records: {} },
    { records: [{ ...write, base: -1 }] },
    { records: [{ ...write, format: 0 }] },
    { records: [{ ...write, payload: 1 }] },
    { records: [{ ...write, kind: "delete" }] },
  ])
    expect(parsePush(body(bad))).toMatchObject({ ok: false });
  expect(parsePush(body({ records: [{ ...write, keyID: "" }] }))).toEqual({
    ok: false,
    error: { kind: "unencrypted" },
  });
  expect(parsePull("a", -1)).toMatchObject({ ok: false, error: { label: "cursor" } });
  expect(parsePull("a", 0, 0)).toMatchObject({ ok: false, error: { label: "limit" } });
  expect(parsePull("a", 0, 5000)).toEqual({
    ok: true,
    value: { deviceID: "a", after: 0, limit: 1000 },
  });
});
