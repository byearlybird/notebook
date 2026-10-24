import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { expect, test, vi } from "vite-plus/test";
import { SpaceObject } from "./space";
import {
  parseCommit,
  parsePlan,
  parsePull,
  parsePush,
  parseReadLog,
  parseReadSegment,
  parseUpload,
} from "@byearlybird/starling-protocol/sync";
import { parseBlobID } from "@byearlybird/starling-protocol/ids";
import { valid } from "@byearlybird/starling-protocol/test-utils";

type SpaceStub = DurableObjectStub<SpaceObject>;
/** A new, empty space. */
const newSpace = (): SpaceStub => env.SPACES.getByName(crypto.randomUUID());
/** Pushes as a client does: through the parser, then to the space's object. */
const push = (space: SpaceStub, deviceID: unknown, mutations: unknown) =>
  space.push(valid(parsePush(deviceID, mutations)));
/** Reads a page as a client does, failing the test if the cursor is ahead of the log. */
async function readPage(
  space: SpaceStub,
  deviceID: unknown,
  after: unknown,
  limit?: unknown,
  segment?: { end: unknown; applied: unknown },
) {
  const result = await space.pull(valid(parsePull(deviceID, after, limit, segment)));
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

test("a reservation left incomplete for a week must be reserved again, within the quota, before it uploads", async () => {
  const space = newSpace();
  const limits = { maxBlobBytes: 100, quotaBytes: 150 };
  const id = (letter: string) => valid(parseBlobID(letter.repeat(22)));
  await space.reserveBlob({ blobID: id("a"), size: 100, ...limits });
  expect(await space.startUpload(id("a"), "upload")).toBe("upload");
  const age = async (days: number) =>
    runInDurableObject(space, (_instance, state) => {
      state.storage.sql.exec("UPDATE blobs SET created_at = created_at - ?", days * 86_400_000);
    });
  await age(8);
  // The expired reservation stops counting, and cannot upload until renewed.
  expect(await space.reserveBlob({ blobID: id("b"), size: 100, ...limits })).toEqual({
    kind: "reserved",
    size: 100,
  });
  expect(await space.blob(id("a"))).toBeUndefined();
  expect(await space.reserveBlob({ blobID: id("a"), size: 100, ...limits })).toEqual({
    kind: "over-quota",
    used: 100,
    quota: 150,
  });
  await space.deleteBlob(id("b"));
  expect(await space.reserveBlob({ blobID: id("a"), size: 100, ...limits })).toEqual({
    kind: "reserved",
    size: 100,
  });
  expect(await space.blob(id("a"))).toEqual({ kind: "reserved", size: 100 });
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Pushes `count` entries from `device`, starting at mutation `first`. */
const pushMany = (space: SpaceStub, device: string, first: number, count: number, epoch = 1) =>
  push(
    space,
    device,
    Array.from({ length: count }, (_, i) => ({
      ...envelope(first + i, `${device}-${first + i}`),
      epoch,
    })),
  );
/** Plans, uploads `parts` placeholder parts, and commits, as a client compacting would. */
async function compact(space: SpaceStub, parts = 2, epoch = 1) {
  const { job } = await space.planCompaction(valid(parsePlan(epoch, "key-1")));
  if (!job) throw new Error("Expected a compaction job");
  for (let part = 0; part < parts; part++)
    expect(
      await space.uploadPart(valid(parseUpload(job.id, part, `${job.start}-${job.end}:${part}`))),
    ).toEqual({ kind: "ok" });
  expect(await space.commitCompaction(valid(parseCommit(job.id, parts, 1)))).toEqual({
    kind: "ok",
  });
  return job;
}

test("a compaction job replaces entries with a segment that pulls in their place", async () => {
  const space = newSpace();
  await pushMany(space, "a", 1, 3);
  await pushMany(space, "b", 1, 3);
  for (const device of ["a", "b"]) await readPage(space, device, 6);
  const { job } = await space.planCompaction(valid(parsePlan(1, "key-1")));
  expect(job).toMatchObject({ start: 0, end: 6, epoch: 1, keyID: "key-1", input: { kind: "log" } });
  // The compacting client reads every payload, its own included.
  expect(
    (await space.readLog(valid(parseReadLog(0, 6)))).entries.map((entry) => entry.payload),
  ).toEqual(["a-1", "a-2", "a-3", "b-1", "b-2", "b-3"]);
  for (const part of [0, 1])
    await space.uploadPart(valid(parseUpload(job!.id, part, `part-${part}`)));
  expect(await space.commitCompaction(valid(parseCommit(job!.id, 2, 1)))).toEqual({ kind: "ok" });

  const segment = {
    kind: "segment",
    start: 0,
    end: 6,
    epoch: 1,
    format: 1,
    keyID: "key-1",
    parts: 2,
  };
  expect(await readPage(space, "c", 0)).toEqual({
    from: 0,
    cursor: 6,
    hasMore: false,
    epoch: 1,
    entries: [
      { ...segment, part: 0, payload: "part-0" },
      { ...segment, part: 1, payload: "part-1" },
    ],
  });
  // A device learns which of its own mutations the segment holds.
  expect(
    (await readPage(space, "a", 0)).entries.map(
      (entry) => entry.kind === "segment" && entry.mutationID,
    ),
  ).toEqual([3, 3]);
  // Retried pushes still skip what the segment replaced, and the log continues after it.
  expect(await push(space, "a", [envelope(3), envelope(4)])).toEqual({
    lastMutationID: 4,
    head: 7,
    appended: 1,
    epoch: 1,
  });
  expect((await readPage(space, "c", 6)).entries).toEqual([entry(7, "a", 4)]);
  expect(await space.readSegment(valid(parseReadSegment(0, 6, 1)))).toEqual({
    kind: "ok",
    payload: "part-1",
  });
  expect(await space.readSegment(valid(parseReadSegment(0, 5, 1)))).toEqual({ kind: "gone" });
});

test("segments pull part by part, and a position inside one gets the whole segment", async () => {
  const space = newSpace();
  await pushMany(space, "a", 1, 6);
  await readPage(space, "a", 6);
  await compact(space, 3);
  await push(space, "a", [envelope(7)]);
  const first = await readPage(space, "b", 0, 2);
  expect(first).toMatchObject({
    from: 0,
    cursor: 0,
    cursorSegment: { end: 6, applied: 2 },
    hasMore: true,
  });
  expect(first.entries.map((entry) => entry.kind === "segment" && entry.part)).toEqual([0, 1]);
  const rest = await readPage(space, "b", 0, 2, { end: 6, applied: 2 });
  expect(rest).toMatchObject({
    from: 0,
    fromSegment: { end: 6, applied: 2 },
    cursor: 7,
    hasMore: false,
  });
  expect(rest.entries).toEqual([
    expect.objectContaining({ kind: "segment", part: 2 }),
    entry(7, "a", 7),
  ]);
  // A position the segment replaced, or progress through a segment a merge has since replaced, starts the segment from its first part.
  for (const [after, segment] of [
    [3, undefined],
    [3, { end: 5, applied: 1 }],
    [0, { end: 5, applied: 1 }],
    [0, { end: 6, applied: 3 }],
  ] as const) {
    const page = await readPage(space, "b", after, 10, segment);
    expect(page).toMatchObject({ from: after, cursor: 7, hasMore: false });
    expect(
      page.entries.map((entry) =>
        entry.kind === "segment" ? `${entry.start}-${entry.end}:${entry.part}` : entry.seq,
      ),
    ).toEqual(["0-6:0", "0-6:1", "0-6:2", 7]);
  }
  // Progress through a segment where none is names a position this log never had.
  expect(await space.pull(valid(parsePull("b", 6, 10, { end: 7, applied: 1 })))).toEqual({
    kind: "cursor-ahead",
    head: 7,
  });
});

test("compaction stops at the position of every device that pulled recently", async () => {
  const space = newSpace();
  await pushMany(space, "a", 1, 6);
  await readPage(space, "a", 6);
  await readPage(space, "b", 2);
  expect((await space.planCompaction(valid(parsePlan(1, "key-1")))).job).toBeNull();
  await readPage(space, "b", 5);
  expect((await space.planCompaction(valid(parsePlan(1, "key-1")))).job).toMatchObject({
    start: 0,
    end: 5,
  });
  // Once b has been quiet for the retention period, compaction passes it.
  const other = newSpace();
  await pushMany(other, "a", 1, 6);
  await readPage(other, "b", 1);
  await sleep(2_100);
  await readPage(other, "a", 6);
  expect((await other.planCompaction(valid(parsePlan(1, "key-1")))).job).toMatchObject({
    start: 0,
    end: 6,
  });
});

test("one job runs at a time; an abandoned or outdated job commits nothing", async () => {
  const space = newSpace();
  await pushMany(space, "a", 1, 6);
  await readPage(space, "a", 6);
  const { job: first } = await space.planCompaction(valid(parsePlan(1, "key-1")));
  expect((await space.planCompaction(valid(parsePlan(1, "key-1")))).job).toBeNull();
  expect(await space.commitCompaction(valid(parseCommit(first!.id, 1, 1)))).toEqual({
    kind: "incomplete",
  });
  await sleep(2_100);
  const { job: second } = await space.planCompaction(valid(parsePlan(1, "key-1")));
  expect(second!.id).not.toBe(first!.id);
  expect(await space.uploadPart(valid(parseUpload(first!.id, 0, "late")))).toEqual({
    kind: "gone",
  });
  expect(await space.commitCompaction(valid(parseCommit(first!.id, 1, 1)))).toEqual({
    kind: "gone",
  });
  await space.uploadPart(valid(parseUpload(second!.id, 0, "on time")));
  expect(await space.commitCompaction(valid(parseCommit(second!.id, 1, 1)))).toEqual({
    kind: "ok",
  });
  expect((await readPage(space, "a", 0)).entries).toEqual([
    expect.objectContaining({ kind: "segment", payload: "on time", parts: 1 }),
  ]);
});

test("compaction leaves entries from a newer epoch than the compacting client's", async () => {
  const space = newSpace();
  await pushMany(space, "a", 1, 4);
  await pushMany(space, "a", 5, 2, 2);
  await readPage(space, "a", 6);
  expect((await space.planCompaction(valid(parsePlan(1, "key-1")))).job).toMatchObject({
    start: 0,
    end: 4,
    epoch: 1,
  });
  // A segment's epoch is its newest entry's, and the space's epoch survives compacting everything.
  const other = newSpace();
  await pushMany(other, "a", 1, 4, 2);
  await readPage(other, "a", 4);
  expect((await other.planCompaction(valid(parsePlan(1, "key-1")))).job).toBeNull();
  await compact(other, 1, 2);
  expect(await readPage(other, "b", 4)).toMatchObject({ cursor: 4, epoch: 2, entries: [] });
  expect(await push(other, "b", [envelope(1)])).toEqual({
    lastMutationID: 0,
    head: 4,
    appended: 0,
    epoch: 2,
  });
});

test("segments of one level merge into the next, keeping each device's last mutation", async () => {
  const space = newSpace();
  await pushMany(space, "a", 1, 4);
  await readPage(space, "a", 4);
  await compact(space, 1);
  await pushMany(space, "b", 1, 4);
  await readPage(space, "a", 8);
  await readPage(space, "b", 8);
  await compact(space, 2);
  const { job } = await space.planCompaction(valid(parsePlan(1, "key-1")));
  expect(job).toMatchObject({
    start: 0,
    end: 8,
    input: {
      kind: "segments",
      segments: [
        { start: 0, end: 4, parts: 1 },
        { start: 4, end: 8, parts: 2 },
      ],
    },
  });
  expect(await space.readSegment(valid(parseReadSegment(4, 8, 1)))).toEqual({
    kind: "ok",
    payload: "4-8:1",
  });
  await space.uploadPart(valid(parseUpload(job!.id, 0, "merged")));
  expect(await space.commitCompaction(valid(parseCommit(job!.id, 1, 1)))).toEqual({ kind: "ok" });
  for (const [device, mutationID] of [
    ["a", 4],
    ["b", 4],
    ["c", undefined],
  ] as const) {
    expect((await readPage(space, device, 0)).entries).toEqual([
      {
        kind: "segment",
        start: 0,
        end: 8,
        epoch: 1,
        format: 1,
        keyID: "key-1",
        part: 0,
        parts: 1,
        payload: "merged",
        ...(mutationID && { mutationID }),
      },
    ]);
  }
  expect(await space.readSegment(valid(parseReadSegment(4, 8, 0)))).toEqual({ kind: "gone" });
});

test("blob reservations hold the space to its limits and repeat safely", async () => {
  const space = newSpace();
  const limits = { maxBlobBytes: 100, quotaBytes: 150 };
  const id = (letter: string) => valid(parseBlobID(letter.repeat(22)));
  expect(await space.reserveBlob({ blobID: id("a"), size: 101, ...limits })).toEqual({
    kind: "too-large",
    limit: 100,
  });
  expect(await space.reserveBlob({ blobID: id("a"), size: 100, ...limits })).toEqual({
    kind: "reserved",
    size: 100,
  });
  expect(await space.reserveBlob({ blobID: id("a"), size: 100, ...limits })).toEqual({
    kind: "reserved",
    size: 100,
  });
  expect(await space.reserveBlob({ blobID: id("a"), size: 99, ...limits })).toEqual({
    kind: "conflict",
  });
  // Reservations in progress count towards the quota.
  expect(await space.reserveBlob({ blobID: id("b"), size: 51, ...limits })).toEqual({
    kind: "over-quota",
    used: 100,
    quota: 150,
  });
  expect(await space.completeBlob(id("a"), 100)).toEqual({ kind: "completed", forgotUpload: null });
  expect(await space.reserveBlob({ blobID: id("a"), size: 100, ...limits })).toEqual({
    kind: "complete",
    size: 100,
  });
  expect(await space.reserveBlob({ blobID: id("b"), size: 50, ...limits })).toEqual({
    kind: "reserved",
    size: 50,
  });

  const listed = await space.listBlobs({ after: null, limit: 1 });
  expect(listed).toEqual({
    blobs: [expect.objectContaining({ blobID: id("a"), size: 100, complete: true })],
    cursor: id("a"),
    now: expect.any(Number),
  });
  expect(await space.listBlobs({ after: listed.cursor, limit: 1 })).toEqual({
    blobs: [expect.objectContaining({ blobID: id("b"), complete: false })],
    cursor: null,
    now: expect.any(Number),
  });

  // A blob has one multipart upload: the first recorded wins, and a forgotten one makes way for another.
  expect(await space.startUpload(id("b"), "first")).toBe("first");
  expect(await space.startUpload(id("b"), "second")).toBe("first");
  expect(await space.reserveBlob({ blobID: id("b"), size: 50, ...limits })).toEqual({
    kind: "multipart",
    size: 50,
    uploadID: "first",
  });
  await space.endUpload(id("b"), "second");
  expect(await space.blob(id("b"))).toEqual({ kind: "multipart", size: 50, uploadID: "first" });
  await space.endUpload(id("b"), "first");
  expect(await space.startUpload(id("b"), "third")).toBe("third");
  expect(
    await space.startUpload(valid(parseBlobID("missing".padEnd(22, "x"))), "fourth"),
  ).toBeNull();

  await space.deleteBlob(id("a"));
  expect(await space.completeBlob(id("a"), 100)).toEqual({ kind: "missing" });
  // So is one completing with another size than reserved, such as an upload begun before the blob was deleted and reserved again.
  expect(await space.completeBlob(id("b"), 51)).toEqual({ kind: "missing" });
  // Completing or deleting a blob hands back the upload it forgot, for the caller to abort.
  expect(await space.completeBlob(id("b"), 50)).toEqual({
    kind: "completed",
    forgotUpload: "third",
  });
  expect(await space.deleteBlob(id("b"))).toBeNull();
  expect(await space.reserveBlob({ blobID: id("c"), size: 100, ...limits })).toEqual({
    kind: "reserved",
    size: 100,
  });
  expect(await space.startUpload(id("c"), "fifth")).toBe("fifth");
  expect(await space.deleteBlob(id("c"))).toBe("fifth");
  await space.destroy();
  expect(await space.listBlobs({ after: null, limit: 10 })).toMatchObject({
    blobs: [],
    cursor: null,
  });
});
