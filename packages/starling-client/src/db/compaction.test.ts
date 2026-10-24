import * as ids from "@byearlybird/starling-protocol/test-utils";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import { describe, expect, test } from "vite-plus/test";
import { testSyncURL } from "@byearlybird/starling-server/test-utils";
import { applyMutation, parseMutation } from "./state";
import type { EntityValue, Mutation } from "./state";
import { compactOnce, foldRecord, MAX_PART_BYTES, packParts, splitUpdate } from "./compaction";
import { createMemoryStorage } from "./storage-memory";
import { createSyncClient } from "./sync-client";
import type { SyncTransport } from "./sync-client";
import { httpTransport } from "./relay-http";
import { decodePull } from "./sync";
import type { PullResponse } from "./sync";
import { openTestDB, readState, testAccountKey } from "./test-utils";
import type { TestDB } from "./test-utils";
import type { JsonObject } from "./storage";

const accountKey = await testAccountKey();

/** A small deterministic generator, so a failing case can be replayed. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const FIELDS = ["a", "b", "c", "d"];
const apply = (state: EntityValue, mutations: readonly Mutation[]) =>
  mutations.reduce(applyMutation, state);

describe("folding", () => {
  const next = random(7);
  const pick = <T>(items: readonly T[]) => items[Math.floor(next() * items.length)]!;
  const document = (): JsonObject =>
    Object.fromEntries(
      FIELDS.filter(() => next() < 0.5).map((field) => [field, Math.floor(next() * 4)]),
    );
  function mutation(): Mutation {
    const roll = next();
    if (roll < 0.1) return { kind: "delete", collection: "notes", entityID: "x" };
    if (roll < 0.35)
      return { kind: "create", collection: "notes", entityID: "x", value: document() };
    const value = document();
    const unset = FIELDS.filter((field) => !(field in value) && next() < 0.3);
    return {
      kind: "update",
      collection: "notes",
      entityID: "x",
      value,
      ...(unset.length && { unset }),
    };
  }
  const state = (): EntityValue => pick([undefined, null, document()]);

  test("a record's fold has the effect of its mutations on any earlier state, and folds of folds do too", () => {
    for (let run = 0; run < 3000; run++) {
      const mutations = Array.from({ length: Math.floor(next() * 9) }, mutation);
      const before = state();
      const folded = foldRecord(mutations, false);
      expect(folded.length).toBeLessThanOrEqual(3);
      for (const each of folded) expect(parseMutation(each)).toEqual({ ok: true, value: each });
      expect(apply(before, folded)).toEqual(apply(before, mutations));
      // From the start of the log, the record starts unknown.
      expect(apply(undefined, foldRecord(mutations, true))).toEqual(apply(undefined, mutations));
      // Merging consecutive segments folds their folds.
      const split = Math.floor(next() * (mutations.length + 1));
      const fromStart = next() < 0.5;
      const merged = foldRecord(
        [
          ...foldRecord(mutations.slice(0, split), fromStart),
          ...foldRecord(mutations.slice(split), false),
        ],
        fromStart,
      );
      const start = fromStart ? undefined : before;
      expect(apply(start, merged)).toEqual(apply(start, mutations));
    }
  });

  test("a fold applies over a state that already holds the start of its range, in logs clients write", () => {
    for (let run = 0; run < 3000; run++) {
      const before = state();
      // Clients update only records they can see, so an unknown record's first update follows its creation.
      let known = before !== undefined;
      const mutations: Mutation[] = [];
      for (let i = Math.floor(next() * 9); i > 0; i--) {
        let each = mutation();
        while (each.kind === "update" && !known) each = mutation();
        known ||= each.kind === "create";
        mutations.push(each);
      }
      const reached = Math.floor(next() * (mutations.length + 1));
      const partway = apply(before, mutations.slice(0, reached));
      expect(apply(partway, foldRecord(mutations, false))).toEqual(apply(before, mutations));
      if (before === undefined)
        expect(apply(partway, foldRecord(mutations, true))).toEqual(apply(before, mutations));
    }
  });

  test("an update that precedes its record's creation is why that assumption matters", () => {
    const mutations: Mutation[] = [
      { kind: "update", collection: "notes", entityID: "x", value: { a: 1 } },
      { kind: "create", collection: "notes", entityID: "x", value: { b: 2 } },
    ];
    expect(apply(undefined, mutations)).toEqual({ b: 2 });
    expect(apply(apply(undefined, mutations), foldRecord(mutations, false))).toEqual({
      a: 1,
      b: 2,
    });
  });

  test("an update too large for one part splits into updates of disjoint fields", async () => {
    const big = "x".repeat(MAX_PART_BYTES / 4);
    const update: Mutation = {
      kind: "update",
      collection: "notes",
      entityID: "x",
      value: { a: big, b: big, c: big, d: big, e: 1 },
      unset: ["f", "g"],
    };
    const pieces = splitUpdate(update);
    expect(pieces.length).toBeGreaterThan(1);
    const before = { f: 1, g: 2, h: 3 };
    expect(apply(before, pieces)).toEqual(apply(before, [update]));
    const parts = await Array.fromAsync(
      packParts([update, { kind: "delete", collection: "notes", entityID: "y" }]),
    );
    for (const part of parts)
      expect(
        new TextEncoder().encode(JSON.stringify({ mutations: part })).byteLength,
      ).toBeLessThanOrEqual(MAX_PART_BYTES);
    expect(
      apply(
        before,
        parts.flat().filter((each) => each.entityID === "x"),
      ),
    ).toEqual(apply(before, [update]));
  });
});

/** Opens a database that syncs with `spaceID` over HTTP; compaction runs only when a test asks. */
async function device(
  spaceID: SpaceID,
  transport: SyncTransport = httpTransport({ url: testSyncURL() }),
) {
  const db = openTestDB(await createMemoryStorage());
  const client = createSyncClient(db, {
    accountKey,
    spaceID,
    transport,
    locks: false,
    compaction: false,
  });
  return { db, sync: () => client.sync() };
}
/** Runs compaction jobs until the relay has none left, returning what each compacted: log entries or segments. */
async function compactAll(spaceID: SpaceID) {
  const http = httpTransport({ url: testSyncURL() }).compact!;
  const kinds: string[] = [];
  const transport = {
    ...http,
    plan: async (...args: Parameters<typeof http.plan>) => {
      const body = (await http.plan(...args)) as { job: { input: { kind: string } } | null };
      if (body.job) kinds.push(body.job.input.kind);
      return body;
    },
  };
  while (
    await compactOnce({
      spaceID,
      epoch: ids.epoch(1),
      accountKey,
      transport,
      signal: new AbortController().signal,
    })
  );
  return kinds;
}
/** Random edits to a few notes, so records are created, updated, recreated and deleted. */
async function edit(db: TestDB, next: () => number, count: number) {
  for (let i = 0; i < count; i++) {
    const id = `note-${Math.floor(next() * 6)}`;
    const roll = next();
    try {
      if (roll < 0.3) await db.insert("notes", { id, title: `created ${i}` });
      else if (roll < 0.9)
        await db.update(
          "notes",
          id,
          next() < 0.5 ? { title: `edited ${i}` } : { score: i, done: next() < 0.5 },
        );
      else await db.delete("notes", id);
    } catch {
      // Updating or deleting a record this device does not have is refused locally.
    }
  }
}

describe("compacting a space", () => {
  test("a new device catches up from segments to the same state, and editing continues after them", async () => {
    const spaceID = ids.spaceID(crypto.randomUUID());
    const next = random(11);
    const [first, second] = [await device(spaceID), await device(spaceID)];
    for (let round = 0; round < 8; round++) {
      await edit(first.db, next, 3);
      await first.sync();
      await edit(second.db, next, 3);
      await second.sync();
    }
    await first.sync();
    // Folds and merges, at the test relay's fanout of two.
    expect(await compactAll(spaceID)).toEqual(expect.arrayContaining(["log", "log", "segments"]));
    const third = await device(spaceID);
    await third.sync();
    expect(await readState(third.db)).toEqual(await readState(first.db));
    expect(await readState(second.db)).toEqual(await readState(first.db));

    await edit(third.db, next, 4);
    await edit(first.db, next, 4);
    for (const each of [third, first, second, third]) await each.sync();
    expect(await readState(first.db)).toEqual(await readState(third.db));
    expect(await readState(second.db)).toEqual(await readState(third.db));
  });

  test(
    "a device whose position a segment replaced applies the segment over its data, keeping changes it had not synced",
    { timeout: 20_000 },
    async () => {
      const spaceID = ids.spaceID(crypto.randomUUID());
      const next = random(23);
      let failPulls = false;
      const http = httpTransport({ url: testSyncURL() });
      // Segments the quiet device received that started before its position.
      const covering: number[] = [];
      const [first, quiet] = [
        await device(spaceID),
        await device(spaceID, {
          ...http,
          pull: async (request, signal) => {
            if (failPulls) throw new Error("Offline");
            const page = (await http.pull(request, signal)) as PullResponse;
            for (const entry of page.entries)
              if (entry.kind === "segment" && entry.start < request.after)
                covering.push(entry.start);
            return page;
          },
        }),
      ];
      await quiet.db.insert("notes", { id: "kept", title: "Synced before going quiet" });
      await quiet.sync();
      await first.sync();
      // Pushed but never pulled back: only a segment can confirm it.
      await quiet.db.update("notes", "kept", { title: "Pushed, then offline" });
      failPulls = true;
      await expect(quiet.sync()).rejects.toThrow("Offline");
      failPulls = false;
      await quiet.db.insert("notes", { id: "offline", title: "Made offline" });

      await edit(first.db, next, 12);
      await first.sync();
      // The quiet device stops holding compaction back once the relay's retention period passes.
      await new Promise((resolve) => setTimeout(resolve, 2_100));
      await first.sync();
      expect((await compactAll(spaceID)).length).toBeGreaterThan(0);

      // The note it synced before going quiet stays visible while the segment applies over it.
      const watched: unknown[] = [];
      const stopWatching = quiet.db.watch(
        (tx) => tx.get("notes", "kept"),
        (note) => watched.push(note),
      );
      await quiet.sync();
      stopWatching();
      expect(covering).not.toEqual([]);
      expect(watched).not.toContain(undefined);
      await first.sync();
      expect(await readState(quiet.db)).toEqual(await readState(first.db));
      expect((await first.db.get("notes", "kept"))?.title).toBe("Pushed, then offline");
      expect(await first.db.get("notes", "offline")).toMatchObject({ title: "Made offline" });
      expect(await quiet.db["~sync"].readPendingTransactions(0, 10)).toEqual([]);
    },
  );

  test("segments too large for one page apply part by part", async () => {
    const spaceID = ids.spaceID(crypto.randomUUID());
    const first = await device(spaceID);
    const text = "y".repeat(600_000);
    for (let i = 0; i < 4; i++) await first.db.insert("notes", { id: `large-${i}`, title: text });
    // The relay learns a device's position when it next pulls.
    await first.sync();
    await first.sync();
    expect(await compactAll(spaceID)).toEqual(["log"]);
    const http = httpTransport({ url: testSyncURL() });
    const requests: unknown[] = [];
    const late = await device(spaceID, {
      ...http,
      pull: (request, signal) => {
        requests.push(request.segment);
        return http.pull(request, signal);
      },
    });
    await late.sync();
    expect(requests).toEqual([undefined, { end: 4, applied: 2 }]);
    expect(await readState(late.db)).toEqual(await readState(first.db));
  });

  test("the leading client compacts on its own once its schedule allows", async () => {
    const spaceID = ids.spaceID(crypto.randomUUID());
    const db = openTestDB(await createMemoryStorage());
    const transport = httpTransport({ url: testSyncURL() });
    const client = createSyncClient(db, {
      accountKey,
      spaceID,
      transport,
      locks: false,
      compaction: { firstAfterMs: 0, everyMs: 0 },
    });
    const stop = client.start();
    try {
      for (let i = 0; i < 6; i++) await db.insert("notes", { id: `note-${i}`, title: "Hello" });
      await client.sync();
      for (let attempt = 0; attempt < 100; attempt++) {
        if (
          isRecordWithPayload(
            await transport
              .compact!.readSegment(
                { spaceID, start: ids.seq(0), end: ids.seq(6), part: 0 },
                AbortSignal.timeout(5_000),
              )
              .catch(() => null),
          )
        )
          return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error("The log was never compacted");
    } finally {
      stop();
    }
  });
});

const isRecordWithPayload = (value: unknown) =>
  typeof value === "object" && value !== null && "payload" in value;

test("pulled segments must continue from the client's position, or cover it", async () => {
  const part = {
    kind: "segment" as const,
    start: 0,
    end: 4,
    epoch: 1,
    format: 1,
    keyID: accountKey.keyID,
    parts: 2,
    payload: "",
  };
  const decode = (
    from: number,
    entries: object[],
    fromSegment?: { end: number; applied: number },
  ) =>
    decodePull(
      {
        from: ids.seq(from),
        ...(fromSegment && {
          fromSegment: { end: ids.seq(fromSegment.end), applied: fromSegment.applied },
        }),
        cursor: ids.seq(4),
        hasMore: false,
        epoch: ids.epoch(1),
        entries: entries as never,
      },
      { spaceID: ids.spaceID("space"), epoch: ids.epoch(1) },
      accountKey,
    );
  await expect(decode(0, [{ ...part, part: 1 }])).rejects.toThrow("out of place");
  await expect(decode(2, [{ ...part, part: 1 }])).rejects.toThrow("out of place");
  await expect(decode(4, [{ ...part, part: 0 }])).rejects.toThrow("out of place");
  await expect(
    decode(0, [
      { ...part, part: 0 },
      { kind: "own-entry", seq: 5, deviceID: "other", mutationID: 1 },
    ]),
  ).rejects.toThrow("out of place");
  // A segment replacing one partway applied must reach at least as far.
  await expect(decode(0, [{ ...part, part: 0 }], { end: 6, applied: 1 })).rejects.toThrow(
    "out of place",
  );
  // A segment covering the position applies from its first part.
  expect(await decode(2, [{ ...part, part: 0 }])).toEqual({
    from: 2,
    cursor: 0,
    cursorSegment: { end: 4, applied: 1 },
    transactions: [{ kind: "invalid" }],
  });
  expect(await decode(0, [{ ...part, part: 0 }], { end: 3, applied: 1 })).toMatchObject({
    cursor: 0,
    cursorSegment: { end: 4, applied: 1 },
  });
  // Undecryptable parts are skipped, like invalid transactions, and the position still advances.
  expect(
    await decode(0, [
      { ...part, part: 0 },
      { ...part, part: 1, mutationID: 3 },
    ]),
  ).toEqual({
    from: 0,
    cursor: 4,
    transactions: [
      { kind: "invalid" },
      { kind: "invalid" },
      { kind: "acknowledged", mutationID: 3 },
    ],
  });
  expect(await decode(0, [{ ...part, part: 0 }])).toEqual({
    from: 0,
    cursor: 0,
    cursorSegment: { end: 4, applied: 1 },
    transactions: [{ kind: "invalid" }],
  });
});
