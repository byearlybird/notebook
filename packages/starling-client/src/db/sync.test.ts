import { describe, expect, test } from "vite-plus/test";
import { testRelay } from "@byearlybird/starling-server/test-utils";
import type { TestRelay } from "@byearlybird/starling-server/test-utils";
import { readState, on, reopenDB, sealed, testAccountKey, testDB } from "./test-utils";
import type { TestDB } from "./test-utils";
import {
  encodePush,
  planPush,
  recordKey,
  RecordTooLargeError,
  recordTargets,
  SyncUpdateRequiredError,
} from "./sync";
import { createSyncClient } from "./sync-client";
import type { SyncTransport } from "./sync-client";
import type { AccountKey } from "./encryption";
import * as ids from "@byearlybird/starling-protocol/test-utils";

/** The space ID payloads are encrypted for; the test relay's spaces never see it. */
const SPACE = ids.spaceID("test-space");
const accountKey = await testAccountKey();

/** Sync requests straight to a relay, without HTTP; `pageSize` overrides the client's. */
const relayTransport = (relay: TestRelay, pageSize?: number): SyncTransport => ({
  push: (request) => relay.push(request),
  pull: ({ deviceID, after, limit }) => relay.pull(deviceID, after, pageSize ?? limit),
});

/** One sync attempt, as the sync client makes it: push and pull until nothing is pending. */
function syncWith(
  relay: TestRelay,
  db: TestDB,
  { key = accountKey, pageSize }: { key?: AccountKey; pageSize?: number } = {},
): Promise<void> {
  const transport = relayTransport(relay, pageSize);
  return createSyncClient(db, { spaceID: SPACE, transport, accountKey: key, locks: false }).sync();
}

/** A push from another device, writing whole records over the versions given. */
async function pushFrom(
  relay: TestRelay,
  device: { deviceID: string; mutationID: number; epoch?: number },
  records: { collection?: string; entityID: string; base?: number; text: string }[],
) {
  const sealedRecords = await Promise.all(
    records.map(({ collection = "notes", entityID, base, text }) =>
      sealed(accountKey, { spaceID: SPACE, ...device, collection, entityID, base }, text),
    ),
  );
  return relay.push({ ...device, epoch: device.epoch ?? 1, records: sealedRecords });
}
/** The relay's latest version. */
const head = async (relay: TestRelay) => (await relay.pull("observer", 0)).cursor;
const recordText = (entityID: string, value: unknown, collection = "notes") =>
  JSON.stringify({ collection, entityID, value });

describe("convergence through the record store", () => {
  async function clients(count: number) {
    const relay = await testRelay();
    const dbs = await Promise.all(Array.from({ length: count }, async () => (await testDB()).db));
    const syncAll = async () => {
      for (let round = 0; round < 2; round++) for (const db of dbs) await syncWith(relay, db);
    };
    return { relay, dbs, syncAll };
  }

  test("concurrent edits to different fields both survive", async () => {
    const {
      dbs: [first, second],
      syncAll,
    } = await clients(2);
    await first!.insert("notes", { id: "a", title: "Original", done: false, score: 1 });
    await syncAll();
    await first!.update("notes", "a", { title: "From first" });
    await second!.update("notes", "a", { done: true });
    await syncAll();
    expect(await first!.get("notes", "a")).toEqual({
      id: "a",
      title: "From first",
      done: true,
      score: 1,
    });
    expect(await second!.get("notes", "a")).toEqual(await first!.get("notes", "a"));
  });

  test("concurrent edits to the same field resolve to the later write", async () => {
    const {
      relay,
      dbs: [first, second],
      syncAll,
    } = await clients(2);
    await first!.insert("notes", { id: "a", title: "Original" });
    await syncAll();
    await first!.update("notes", "a", { title: "From first" });
    await second!.update("notes", "a", { title: "From second", score: 2 });
    // Second writes first, so first's push is stale, rebases and writes later, winning the title.
    await syncWith(relay, second!);
    expect(await second!.get("notes", "a")).toEqual({ id: "a", title: "From second", score: 2 });
    await syncWith(relay, first!);
    expect(await first!.get("notes", "a")).toEqual({ id: "a", title: "From first", score: 2 });
    await syncAll();
    expect(await second!.get("notes", "a")).toEqual({ id: "a", title: "From first", score: 2 });
  });

  test("deletion wins over a concurrent update in either order", async () => {
    for (const deleterFirst of [true, false]) {
      const {
        relay,
        dbs: [deleter, editor],
        syncAll,
      } = await clients(2);
      await deleter!.insert("notes", { id: "a", title: "Original" });
      await syncAll();
      await deleter!.delete("notes", "a");
      await editor!.update("notes", "a", { title: "Late edit" });
      for (const db of deleterFirst ? [deleter!, editor!] : [editor!, deleter!])
        await syncWith(relay, db);
      await syncAll();
      for (const db of [deleter!, editor!]) {
        expect(await db.get("notes", "a")).toBeUndefined();
        await expect(db.insert("notes", { id: "a", title: "Reused" })).rejects.toThrow(
          "cannot be reused",
        );
      }
      expect(await readState(deleter!)).toEqual(await readState(editor!));
    }
  });

  test("a push whose answer was lost is never applied twice", async () => {
    const {
      relay,
      dbs: [first, second],
    } = await clients(2);
    await first!.insert("notes", { id: "a", title: "A", score: 1 });
    await first!.increment("notes", "a", { score: 2 });
    const port = first!["~sync"];
    const { deviceID } = await port.getSyncPosition();
    const pending = await port.readPendingTransactions(10);
    const targets = await recordTargets(pending, accountKey.labelKey);
    const { records } = await port.readConfirmed(targets);
    const labels = new Map(targets.map((t) => [recordKey(t.collection, t.entityID), t.label]));
    const request = await encodePush(
      planPush(pending, (c, id) => records.get(recordKey(c, id))!, Infinity),
      (c, id) => labels.get(recordKey(c, id))!,
      { spaceID: SPACE, deviceID, epoch: ids.epoch(1) },
      accountKey,
    );
    expect(await relay.push(request)).toEqual({ kind: "applied", head: 1 });
    // The answer was lost; the client retries the same push, then makes another change.
    expect(await relay.push(request)).toEqual({ kind: "applied", head: 1 });
    await first!.increment("notes", "a", { score: 10 });
    await syncWith(relay, first!);
    await syncWith(relay, second!);
    expect(await second!.get("notes", "a")).toEqual({ id: "a", title: "A", score: 13 });
    expect(await first!.get("notes", "a")).toEqual({ id: "a", title: "A", score: 13 });
    expect(await port.readPendingTransactions(10)).toEqual([]);
  });

  test("a long-offline client catches up past many pages in one commit and keeps its pending edits", async () => {
    const {
      relay,
      dbs: [online, offline],
    } = await clients(2);
    await online!.insert("notes", { id: "shared", title: "Shared", done: false });
    await online!.insert("notes", { id: "doomed", title: "Doomed" });
    await syncWith(relay, online!);
    await syncWith(relay, offline!);
    await offline!.update("notes", "shared", { done: true });
    await offline!.insert("notes", { id: "offline", title: "Made offline" });
    for (let i = 0; i < 1200; i++)
      await online!.insert("notes", { id: `n${i}`, title: `Note ${i}` });
    await online!.update("notes", "shared", { title: "Renamed online" });
    await online!.delete("notes", "doomed");
    await syncWith(relay, online!);

    let notified = 0;
    offline!.subscribe(
      on("notes", () => {
        notified++;
      }),
    );
    await syncWith(relay, offline!);
    // One commit for everything pulled, then one more for the pull confirming its own push.
    expect(notified).toBeLessThanOrEqual(2);
    await syncWith(relay, online!);
    expect(await offline!.get("notes", "shared")).toEqual({
      id: "shared",
      title: "Renamed online",
      done: true,
    });
    expect(await offline!.get("notes", "doomed")).toBeUndefined();
    await expect(offline!.insert("notes", { id: "doomed", title: "Reused" })).rejects.toThrow(
      "cannot be reused",
    );
    expect(await offline!.query("notes")).toHaveLength(1202);
    expect(await readState(online!)).toEqual(await readState(offline!));
    expect(await offline!["~sync"].readPendingTransactions(10)).toEqual([]);
  });

  test("a transaction shows whole even when a later write moves one of its records past a page", async () => {
    const {
      relay,
      dbs: [writer, reader, other],
      syncAll,
    } = await clients(3);
    await writer!.insert("notes", { id: "a", title: "A" });
    await writer!.insert("notes", { id: "b", title: "B" });
    await syncAll();
    // One transaction moves both; then another device writes b again, moving it to the head.
    await writer!.transaction(async (tx) => {
      await tx.update("notes", "a", { title: "A moved" });
      await tx.update("notes", "b", { title: "B moved" });
    });
    await syncWith(relay, writer!);
    await syncWith(relay, other!);
    await other!.update("notes", "b", { done: true });
    await syncWith(relay, other!);

    // Each read starts at its commit, before sync can apply anything more.
    const seen: Promise<unknown>[] = [];
    reader!.subscribe(on("notes", () => seen.push(reader!.query("notes"))));
    // One record a page: applied page by page, a would move before b.
    await syncWith(relay, reader!, { pageSize: 1 });
    expect(await Promise.all(seen)).toEqual([
      [
        { id: "a", title: "A moved" },
        { id: "b", title: "B moved", done: true },
      ],
    ]);
  });

  test("an invalid record is skipped the same way on every client, and its record can still be written", async () => {
    const {
      relay,
      dbs: [first, second],
      syncAll,
    } = await clients(2);
    await first!.insert("notes", { id: "a", title: "A" });
    await syncAll();
    // A broken device writes a over its version, with payloads no client can use.
    for (const [mutationID, text] of [
      [1, "not json"],
      [2, recordText("a", [])],
      [3, recordText("b", { title: "Under a's label" })],
    ] as const) {
      await pushFrom(relay, { deviceID: "broken", mutationID }, [
        { entityID: "a", base: await head(relay), text },
      ]);
    }
    await syncAll();
    expect(await first!.query("notes")).toEqual([{ id: "a", title: "A" }]);
    expect(await readState(second!)).toEqual(await readState(first!));
    // Every client keeps the broken write's version, so a push over it is not stale.
    await second!.update("notes", "a", { title: "Fixed" });
    await syncAll();
    expect(await first!.get("notes", "a")).toEqual({ id: "a", title: "Fixed" });
    expect((await relay.pull("observer", 0)).records).toHaveLength(1);
  });

  test("a record that a rebase grows past the limit is not sent, until a write elsewhere shrinks it", async () => {
    const {
      relay,
      dbs: [first, second],
      syncAll,
    } = await clients(2);
    await first!.insert("notes", { id: "a", title: "Original" });
    await syncAll();
    // Each fits on its own, about 667 KB once encrypted, but not both in one record.
    await first!.update("notes", "a", { title: "x".repeat(500_000) });
    await second!.update("notes", "a", { status: "y".repeat(500_000) });
    await syncWith(relay, first!);
    const tooLarge = await syncWith(relay, second!).catch((error: unknown) => error);
    expect(tooLarge).toBeInstanceOf(RecordTooLargeError);
    expect(tooLarge).toMatchObject({ collection: "notes", entityID: "a" });
    expect(await second!.get("notes", "a")).toMatchObject({ title: "x".repeat(500_000) });

    await first!.update("notes", "a", { title: "Short" });
    await syncWith(relay, first!);
    await syncAll();
    for (const db of [first!, second!])
      expect(await db.get("notes", "a")).toEqual({
        id: "a",
        title: "Short",
        status: "y".repeat(500_000),
      });
  });

  test("field removals sync, and a concurrent update to another field survives", async () => {
    const {
      relay,
      dbs: [first, second],
      syncAll,
    } = await clients(2);
    await first!.insert("notes", { id: "a", title: "A", done: true, score: 1 });
    await syncAll();
    await second!.update("notes", "a", { score: 2 });
    // Another device writes the record first, without a field.
    await pushFrom(relay, { deviceID: "remover", mutationID: 1 }, [
      {
        entityID: "a",
        base: await head(relay),
        text: recordText("a", { id: "a", title: "A", score: 1 }),
      },
    ]);
    await syncAll();
    for (const db of [first!, second!])
      expect(await db.get("notes", "a")).toEqual({ id: "a", title: "A", score: 2 });
  });

  test("concurrent increments all count, and a set orders with them by write", async () => {
    const {
      relay,
      dbs: [first, second],
      syncAll,
    } = await clients(2);
    await first!.insert("notes", { id: "a", title: "A", score: 10 });
    await syncAll();
    await first!.increment("notes", "a", { score: 5 });
    await second!.increment("notes", "a", { score: -3 });
    await syncAll();
    for (const db of [first!, second!]) expect((await db.get("notes", "a"))?.score).toBe(12);

    // The first device pushes first each round, so the second's change writes over it.
    await first!.update("notes", "a", { score: 100 });
    await second!.increment("notes", "a", { score: 1 });
    await syncAll();
    for (const db of [first!, second!]) expect((await db.get("notes", "a"))?.score).toBe(101);

    await first!.increment("notes", "a", { score: 1 });
    await second!.update("notes", "a", { score: 50 });
    await syncAll();
    for (const db of [first!, second!]) expect((await db.get("notes", "a"))?.score).toBe(50);
    // The relay holds one row for the record, whatever its history.
    expect((await relay.pull("observer", 0)).records).toHaveLength(1);
  });

  test("an unknown payload format stops the pull without changing local data", async () => {
    const {
      relay,
      dbs: [db],
    } = await clients(1);
    await relay.push({
      deviceID: "future-device",
      mutationID: 1,
      epoch: 1,
      records: [{ kind: "write", label: "x", base: 0, format: 7, keyID: "k", payload: "opaque" }],
    });
    await expect(syncWith(relay, db!)).rejects.toThrow("Unsupported payload format");
    expect((await db!["~sync"].getSyncPosition()).cursor).toBe(0);
  });

  test("the relay holds only ciphertext, which clients with the key read", async () => {
    const relay = await testRelay();
    const { db: first } = await testDB();
    const { db: second } = await testDB();
    await first.insert("notes", { id: "secret", title: "Top secret" });
    await syncWith(relay, first);
    await syncWith(relay, second);
    expect(await second.get("notes", "secret")).toEqual({ id: "secret", title: "Top secret" });
    const [row] = (await relay.pull("observer", 0)).records;
    expect(row).toMatchObject({ format: 3, keyID: accountKey.keyID });
    expect(JSON.stringify(row)).not.toContain("secret");
    expect(JSON.stringify(row)).not.toContain("notes");
    // A client with another key stops instead of skipping what it cannot read.
    const { db: stranger } = await testDB();
    await expect(syncWith(relay, stranger, { key: await testAccountKey() })).rejects.toThrow(
      "cannot decrypt",
    );
    expect((await stranger["~sync"].getSyncPosition()).cursor).toBe(0);
  });
});

describe("schema epochs", () => {
  // Epoch 2 replaced the `status` string with a `done` flag, a change epoch 1 clients cannot keep writing.
  const epochTwo = { epoch: 2 };

  test("clients on an older epoch stop syncing until they update, then catch up", async () => {
    const relay = await testRelay();
    const { db: old, name } = await testDB();
    const { db: idle } = await testDB();
    const { db: current } = await testDB(epochTwo);
    await old.insert("notes", { id: "a", title: "A", status: "done" });
    await old.insert("notes", { id: "b", title: "B", status: "open" });
    await syncWith(relay, old);
    // Newer clients read older data.
    await syncWith(relay, current);
    expect(await current.get("notes", "a")).toEqual({ id: "a", title: "A", status: "done" });

    await current.update("notes", "a", { title: "Renamed", done: false });
    await syncWith(relay, current);
    await old.update("notes", "a", { status: "open" });
    // The relay refuses the older client's write, which stays pending and visible locally.
    await expect(syncWith(relay, old)).rejects.toThrow(SyncUpdateRequiredError);
    expect(await old.get("notes", "a")).toEqual({ id: "a", title: "A", status: "open" });
    expect(await old["~sync"].readPendingTransactions(10)).toHaveLength(1);
    // An older client with nothing to send applies nothing from a pull holding a newer record.
    await expect(syncWith(relay, idle)).rejects.toMatchObject({ epoch: 1, requiredEpoch: 2 });
    expect(await idle.query("notes")).toEqual([]);
    expect((await idle["~sync"].getSyncPosition()).cursor).toBe(0);

    // After updating, the pending write goes through and every client converges.
    await old.close();
    const updated = await reopenDB(name, epochTwo);
    await syncWith(relay, updated);
    await syncWith(relay, current);
    expect(await updated.get("notes", "a")).toEqual({
      id: "a",
      title: "Renamed",
      status: "open",
      done: false,
    });
    expect(await current.get("notes", "a")).toEqual(await updated.get("notes", "a"));
  });

  test("a handle on an older epoch never sends changes another handle made on a newer epoch", async () => {
    const relay = await testRelay();
    // Two tabs of one browser: one storage, one device, different app versions.
    const { db: old, name } = await testDB();
    const updated = await reopenDB(name, epochTwo);
    const { db: reader } = await testDB(epochTwo);
    await old.insert("notes", { id: "a", title: "A", status: "open" });
    await updated.insert("notes", { id: "b", title: "B", done: true });
    await old.insert("notes", { id: "c", title: "C", status: "done" });
    expect((await old["~sync"].readPendingTransactions(10)).map(({ epoch }) => epoch)).toEqual([
      1, 2, 1,
    ]);
    const epochs = async () => (await relay.pull("observer", 0)).records.map(({ epoch }) => epoch);

    // The older handle sends what came before the newer change, then stops.
    await expect(syncWith(relay, old)).rejects.toMatchObject({ epoch: 1, requiredEpoch: 2 });
    expect(await epochs()).toEqual([1]);
    // The newer handle sends the rest on its epoch, the older change included.
    await syncWith(relay, updated);
    expect(await epochs()).toEqual([1, 2, 2]);
    expect(await updated["~sync"].readPendingTransactions(10)).toEqual([]);
    await syncWith(relay, reader);
    expect((await reader.query("notes")).map(({ id, done }) => ({ id, done }))).toEqual([
      { id: "a", done: undefined },
      { id: "b", done: true },
      { id: "c", done: undefined },
    ]);
  });
});

describe("storage compatibility", () => {
  test("clients converge through one relay", async () => {
    const relay = await testRelay();
    const { db: first } = await testDB();
    const { db: second } = await testDB();
    await first.insert("notes", { id: "😀", title: "Original", done: false });
    await second.insert("notes", {
      id: "é",
      title: "Accented",
      object: { b: 2, a: null },
    });
    await syncWith(relay, first);
    await syncWith(relay, second);
    await syncWith(relay, first);
    await first.update("notes", "😀", { title: "Edited" });
    await second.update("notes", "😀", { done: true });
    await first.insert("notes", { id: "deleted", title: "Gone" });
    await first.delete("notes", "deleted");
    await syncWith(relay, first);
    await syncWith(relay, second);
    await syncWith(relay, first);
    expect(await first.query("notes")).toEqual<unknown>([
      { id: "é", title: "Accented", object: { a: null, b: 2 } },
      { id: "😀", title: "Edited", done: true },
    ]);
    expect(await second.query("notes")).toEqual(await first.query("notes"));
    expect(await readState(first)).toEqual(await readState(second));
  });
});
