import { describe, expect, test as baseTest } from "vite-plus/test";
import "fake-indexeddb/auto";
import { testRelay } from "@byearlybird/starling-server/test-utils";
import type { TestRelay } from "@byearlybird/starling-server/test-utils";
import {
  backends,
  create,
  sealed,
  testAccountKey,
  readState,
  receive,
  on,
  reopenDB,
  testDB as createTestDB,
} from "./test-utils";
import type { Note } from "./test-utils";
import { decodePull, encodePending, sendablePending, SyncUpdateRequiredError } from "./sync";
import type { SyncPort } from "./sync";
import type { AccountKey } from "./encryption";
import * as ids from "@byearlybird/starling-protocol/test-utils";

/** The space ID payloads are encoded for; the test relay's spaces never see it. */
const SPACE = ids.spaceID("test-space");
const accountKey = await testAccountKey();

/**
 * One sync round against a relay without HTTP: push everything pending, then
 * pull to the head. Like the HTTP client, it stops once the log needs a newer epoch.
 */
async function syncWith(
  relay: TestRelay,
  db: SyncPort,
  key: AccountKey = accountKey,
  spaceID = SPACE,
): Promise<void> {
  const { deviceID, epoch } = await db.getSyncPosition();
  const sendable = sendablePending(
    await db.readPendingTransactions(0, Number.MAX_SAFE_INTEGER),
    epoch,
  );
  const { pending } = sendable;
  const pushed = pending.length
    ? await relay.push(deviceID, await encodePending(pending, { spaceID, deviceID, epoch }, key))
    : undefined;
  let hasMore = true;
  while (hasMore) {
    const pull = await relay.pull(deviceID, (await db.getSyncPosition()).cursor);
    const decoded = await decodePull(pull, { spaceID, epoch }, key);
    await db.applyPull(decoded);
    if (decoded.requiredEpoch) throw new SyncUpdateRequiredError(epoch, decoded.requiredEpoch);
    hasMore = pull.hasMore;
  }
  if (pushed && pushed.epoch > epoch) throw new SyncUpdateRequiredError(epoch, pushed.epoch);
  if (sendable.requiredEpoch) throw new SyncUpdateRequiredError(epoch, sendable.requiredEpoch);
}

describe("server-ordered convergence", () => {
  for (const backend of backends) {
    const testDB = () => createTestDB(backend);
    const test = (title: string, run: () => Promise<void>) => baseTest(`${backend}: ${title}`, run);
    async function clients(count: number) {
      const relay = await testRelay();
      const dbs = await Promise.all(Array.from({ length: count }, async () => (await testDB()).db));
      const syncAll = async () => {
        for (let round = 0; round < 2; round++)
          for (const db of dbs) await syncWith(relay, db["~sync"]);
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

    test("concurrent edits to the same field resolve to the later one in server order", async () => {
      const {
        relay,
        dbs: [first, second],
        syncAll,
      } = await clients(2);
      await first!.insert("notes", { id: "a", title: "Original" });
      await syncAll();
      await first!.update("notes", "a", { title: "From first" });
      await second!.update("notes", "a", { title: "From second", score: 2 });
      // Second reaches the server first, so first's edit is later and wins the title.
      await syncWith(relay, second!["~sync"]);
      expect(await second!.get("notes", "a")).toEqual({ id: "a", title: "From second", score: 2 });
      await syncWith(relay, first!["~sync"]);
      // First's pending edit rebases on top of second's, without flickering back.
      expect(await first!.get("notes", "a")).toEqual({ id: "a", title: "From first", score: 2 });
      await syncAll();
      expect(await second!.get("notes", "a")).toEqual({ id: "a", title: "From first", score: 2 });
    });

    test("deletion wins over a concurrent update in either server order", async () => {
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
          await syncWith(relay, db["~sync"]);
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

    test("a retried push does not duplicate mutations", async () => {
      const {
        relay,
        dbs: [first, second],
      } = await clients(2);
      await first!.insert("notes", { id: "a", title: "A", score: 1 });
      await first!.update("notes", "a", { score: 2 });
      const { deviceID } = await first!["~sync"].getSyncPosition();
      const envelopes = await encodePending(
        await first!["~sync"].readPendingTransactions(0, 10),
        { spaceID: SPACE, deviceID, epoch: ids.epoch(1) },
        accountKey,
      );
      expect(await relay.push(deviceID, envelopes)).toEqual({
        lastMutationID: 2,
        head: 2,
        appended: 2,
        epoch: ids.epoch(1),
      });
      // The reply was lost; the client retries the same and a later batch.
      await first!.update("notes", "a", { score: 3 });
      const retried = await encodePending(
        await first!["~sync"].readPendingTransactions(0, 10),
        { spaceID: SPACE, deviceID, epoch: ids.epoch(1) },
        accountKey,
      );
      expect(await relay.push(deviceID, retried)).toEqual({
        lastMutationID: 3,
        head: 3,
        appended: 1,
        epoch: ids.epoch(1),
      });
      expect(await relay.push(deviceID, retried)).toEqual({
        lastMutationID: 3,
        head: 3,
        appended: 0,
        epoch: ids.epoch(1),
      });
      await syncWith(relay, first!["~sync"]);
      await syncWith(relay, second!["~sync"]);
      expect((await relay.pull("observer", 0)).entries.map(({ mutationID }) => mutationID)).toEqual(
        [1, 2, 3],
      );
      expect(await second!.get("notes", "a")).toEqual({ id: "a", title: "A", score: 3 });
      expect(await first!["~sync"].readPendingTransactions(0, 10)).toEqual([]);
    });

    test("a long-offline client catches up by replaying the log and keeps its pending edits", async () => {
      const {
        relay,
        dbs: [online, offline],
      } = await clients(2);
      await online!.insert("notes", { id: "shared", title: "Shared", done: false });
      await online!.insert("notes", { id: "doomed", title: "Doomed" });
      await syncWith(relay, online!["~sync"]);
      await syncWith(relay, offline!["~sync"]);
      // Offline edits while the other client keeps working, past several pull pages.
      await offline!.update("notes", "shared", { done: true });
      await offline!.insert("notes", { id: "offline", title: "Made offline" });
      for (let i = 0; i < 1200; i++)
        await online!.insert("notes", { id: `n${i}`, title: `Note ${i}` });
      await online!.update("notes", "shared", { title: "Renamed online" });
      await online!.delete("notes", "doomed");
      await syncWith(relay, online!["~sync"]);

      let notified = 0;
      offline!.subscribe(
        on("notes", () => {
          notified++;
        }),
      );
      await syncWith(relay, offline!["~sync"]);
      expect(notified).toBeGreaterThan(1);
      await syncWith(relay, online!["~sync"]);
      expect(await offline!.get("notes", "shared")).toEqual({
        id: "shared",
        title: "Renamed online",
        done: true,
      });
      expect(await offline!.get("notes", "doomed")).toBeUndefined();
      await expect(offline!.insert("notes", { id: "doomed", title: "Reused" })).rejects.toThrow(
        "cannot be reused",
      );
      expect((await offline!.query("notes")).data).toHaveLength(1202);
      expect(await readState(online!)).toEqual(await readState(offline!));
      expect(await offline!["~sync"].readPendingTransactions(0, 10)).toEqual([]);
    });

    test("invalid transactions are skipped whole, the same way on every client", async () => {
      const {
        relay,
        dbs: [first, second],
        syncAll,
      } = await clients(2);
      await first!.insert("notes", { id: "a", title: "A" });
      await syncAll();
      const pushRaw = async (text: string, mutationID: number) =>
        relay.push("broken-device", [
          await sealed(accountKey, { spaceID: SPACE, deviceID: "broken-device", mutationID }, text),
        ]);
      const tx = (...mutations: unknown[]) => JSON.stringify({ mutations });
      await pushRaw("not json", 1);
      await pushRaw(tx({ kind: "update", collection: "notes", entityID: "a", value: [] }), 2);
      await pushRaw(
        JSON.stringify({
          v: 99,
          mutations: [
            { kind: "update", collection: "notes", entityID: "a", value: { title: "Future" } },
          ],
        }),
        3,
      );
      await pushRaw(tx(), 4);
      // One invalid mutation discards its whole transaction, including the valid one before it.
      await pushRaw(
        tx(
          { kind: "create", collection: "notes", entityID: "b", value: { title: "Half" } },
          { kind: "update", collection: "notes", entityID: "a" },
        ),
        5,
      );
      await pushRaw(
        tx({ kind: "update", collection: "notes", entityID: "a", value: { title: "Valid" } }),
        6,
      );
      await syncAll();
      expect((await first!.query("notes")).data).toEqual([{ id: "a", title: "Valid" }]);
      expect(await readState(second!)).toEqual(await readState(first!));
      expect((await first!["~sync"].getSyncPosition()).cursor).toBe(7);
    });

    test("a transaction travels as one log entry and applies whole on other clients", async () => {
      const {
        relay,
        dbs: [writer, reader],
        syncAll,
      } = await clients(2);
      await writer!.insert("notes", { id: "a", title: "A", done: false });
      await syncAll();
      const { head } = await relay.push("probe", []);
      await writer!.transaction(async (tx) => {
        await tx.update("notes", "a", { done: true });
        await tx.insert("notes", { id: "b", title: "B" });
        await tx.delete("notes", "a");
      });
      await syncWith(relay, writer!["~sync"]);
      expect((await relay.push("probe", [])).head).toBe(head + 1);
      // Even a one-entry page carries the whole transaction.
      const { deviceID, cursor } = await reader!["~sync"].getSyncPosition();
      const page = await relay.pull(deviceID, cursor, 1);
      expect(
        await reader!["~sync"].applyPull(
          await decodePull(page, { spaceID: SPACE, epoch: ids.epoch(1) }, accountKey),
        ),
      ).toBe(true);
      expect((await reader!.query("notes")).data).toEqual([{ id: "b", title: "B" }]);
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
      // Another client removes a field first in server order.
      const removal = {
        mutations: [
          { kind: "update", collection: "notes", entityID: "a", value: {}, unset: ["done"] },
        ],
      };
      await relay.push("remover", [
        await sealed(
          accountKey,
          { spaceID: SPACE, deviceID: "remover", mutationID: 1 },
          JSON.stringify(removal),
        ),
      ]);
      await syncAll();
      for (const db of [first!, second!])
        expect(await db.get("notes", "a")).toEqual({ id: "a", title: "A", score: 2 });
    });

    test("an unknown payload format stops the pull without changing local data", async () => {
      const {
        relay,
        dbs: [db],
      } = await clients(1);
      await relay.push("future-device", [
        { mutationID: 1, epoch: 1, format: 7, keyID: "k", payload: "opaque" },
      ]);
      const pull = await relay.pull((await db!["~sync"].getSyncPosition()).deviceID, 0);
      await expect(
        decodePull(pull, { spaceID: SPACE, epoch: ids.epoch(1) }, accountKey),
      ).rejects.toThrow("Unsupported payload format");
      expect((await db!["~sync"].getSyncPosition()).cursor).toBe(0);
    });

    test("pulls notify changed collections once and unchanged pulls notify nothing", async () => {
      const { db } = await testDB();
      const notifications: string[] = [];
      db.subscribe(on("notes", () => notifications.push("notes")));
      db.subscribe(on("tasks", () => notifications.push("tasks")));
      await receive(
        db["~sync"],
        create("a", { title: "A" }),
        create("b", { title: "B" }),
        create("t", { title: "T" }, "tasks"),
      );
      expect(notifications).toEqual(["notes", "tasks"]);
      await receive(db["~sync"], create("a", { title: "Duplicate ID" }), undefined);
      expect(notifications).toEqual(["notes", "tasks"]);
    });

    test("the relay holds only ciphertext, which clients with the key read", async () => {
      const relay = await testRelay();
      const { db: first } = await testDB();
      const { db: second } = await testDB();
      await first.insert("notes", { id: "secret", title: "Top secret" });
      await syncWith(relay, first["~sync"]);
      await syncWith(relay, second["~sync"]);
      expect(await second.get("notes", "secret")).toEqual({ id: "secret", title: "Top secret" });
      const [entry] = (await relay.pull("observer", 0)).entries;
      expect(entry).toMatchObject({ format: 1, keyID: accountKey.keyID });
      expect(JSON.stringify(entry)).not.toContain("secret");
      // A client with another key stops instead of skipping what it cannot read.
      const { db: stranger } = await testDB();
      await expect(syncWith(relay, stranger["~sync"], await testAccountKey())).rejects.toThrow(
        "cannot decrypt",
      );
      expect((await stranger["~sync"].getSyncPosition()).cursor).toBe(0);
    });
  }
});

describe("schema epochs", () => {
  // Epoch 2 replaced the `status` string with a `done` flag, a change epoch 1 clients cannot keep writing.
  const epochTwo = {
    epoch: 2,
    upgrade: {
      notes: (stored: Record<string, unknown>) =>
        ({ ...stored, done: stored.done ?? stored.status === "done" }) as Note,
    },
  };

  baseTest("clients on an older epoch stop syncing until they update, then catch up", async () => {
    const relay = await testRelay();
    const { db: old, name } = await createTestDB("indexeddb");
    const { db: idle } = await createTestDB("indexeddb");
    const { db: current } = await createTestDB("indexeddb", epochTwo);
    await old.insert("notes", { id: "a", title: "A", status: "done" });
    await syncWith(relay, old["~sync"]);
    // Newer clients read older data through their upgrade.
    await syncWith(relay, current["~sync"]);
    expect(await current.get("notes", "a")).toEqual({
      id: "a",
      title: "A",
      status: "done",
      done: true,
    });

    await current.update("notes", "a", { title: "Renamed", done: false });
    await syncWith(relay, current["~sync"]);
    await old.update("notes", "a", { status: "open" });
    // The relay refuses the older client's write, which stays pending and visible locally.
    await expect(syncWith(relay, old["~sync"])).rejects.toThrow(SyncUpdateRequiredError);
    expect(await old.get("notes", "a")).toEqual({ id: "a", title: "A", status: "open" });
    expect(await old["~sync"].readPendingTransactions(0, 10)).toHaveLength(1);
    // An older client with nothing to send applies the log up to the first newer entry, then stops.
    await expect(syncWith(relay, idle["~sync"])).rejects.toMatchObject({
      epoch: 1,
      requiredEpoch: 2,
    });
    expect(await idle.get("notes", "a")).toEqual({ id: "a", title: "A", status: "done" });
    expect((await idle["~sync"].getSyncPosition()).cursor).toBe(1);

    // After updating, the pending write goes through and every client converges.
    await old.close();
    const updated = await reopenDB("indexeddb", name, epochTwo);
    await syncWith(relay, updated["~sync"]);
    await syncWith(relay, current["~sync"]);
    expect(await updated.get("notes", "a")).toEqual({
      id: "a",
      title: "Renamed",
      status: "open",
      done: false,
    });
    expect(await current.get("notes", "a")).toEqual(await updated.get("notes", "a"));
  });

  /** The epoch of each log entry, read by a device that sent none of them. */
  const loggedEpochs = async (relay: TestRelay) =>
    (await relay.pull("observer", 0)).entries.map((entry) =>
      "epoch" in entry ? entry.epoch : undefined,
    );

  baseTest(
    "a handle on an older epoch never sends changes another handle made on a newer epoch",
    async () => {
      const relay = await testRelay();
      // Two tabs of one browser: one storage, one device, different app versions.
      const { db: old, name } = await createTestDB("indexeddb");
      const updated = await reopenDB("indexeddb", name, epochTwo);
      const { db: reader } = await createTestDB("indexeddb", epochTwo);
      await old.insert("notes", { id: "a", title: "A", status: "open" });
      await updated.insert("notes", { id: "b", title: "B", done: true });
      await old.insert("notes", { id: "c", title: "C", status: "done" });
      expect((await old["~sync"].readPendingTransactions(0, 10)).map(({ epoch }) => epoch)).toEqual(
        [1, 2, 1],
      );

      // The older handle sends what came before the newer change, then stops.
      await expect(syncWith(relay, old["~sync"])).rejects.toMatchObject({
        epoch: 1,
        requiredEpoch: 2,
      });
      expect(await loggedEpochs(relay)).toEqual([1]);
      // The newer handle sends the rest on its epoch, the older change included.
      await syncWith(relay, updated["~sync"]);
      expect(await loggedEpochs(relay)).toEqual([1, 2, 2]);
      expect(await updated["~sync"].readPendingTransactions(0, 10)).toEqual([]);
      await syncWith(relay, reader["~sync"]);
      expect((await reader.query("notes")).data.map(({ id, done }) => ({ id, done }))).toEqual([
        { id: "a", done: false },
        { id: "b", done: true },
        { id: "c", done: true },
      ]);
    },
  );

  baseTest("a pull page stops before the first entry from a newer epoch", async () => {
    const relay = await testRelay();
    const { db } = await createTestDB("memory");
    const payload = (entityID: string) =>
      JSON.stringify({ mutations: [create(entityID, { title: entityID })] });
    await relay.push("other", [
      await sealed(accountKey, { spaceID: SPACE, deviceID: "other", mutationID: 1 }, payload("a")),
      await sealed(
        accountKey,
        { spaceID: SPACE, deviceID: "other", mutationID: 2, epoch: 3 },
        payload("b"),
      ),
    ]);
    const pull = await relay.pull((await db["~sync"].getSyncPosition()).deviceID, 0);
    expect(pull.epoch).toBe(3);
    const decoded = await decodePull(pull, { spaceID: SPACE, epoch: ids.epoch(1) }, accountKey);
    expect(decoded).toMatchObject({ from: 0, cursor: 1, requiredEpoch: 3 });
    expect(decoded.transactions).toHaveLength(1);
    // A client on that epoch or later reads the whole page.
    expect(
      await decodePull(pull, { spaceID: SPACE, epoch: ids.epoch(3) }, accountKey),
    ).toMatchObject({
      cursor: 2,
      transactions: [
        expect.objectContaining({ kind: "mutations" }),
        expect.objectContaining({ kind: "mutations" }),
      ],
    });
    expect(
      (await decodePull(pull, { spaceID: SPACE, epoch: ids.epoch(3) }, accountKey)).requiredEpoch,
    ).toBeUndefined();
  });
});

describe("storage compatibility", () => {
  for (const firstBackend of backends)
    for (const secondBackend of backends) {
      baseTest(
        `${firstBackend} ↔ ${secondBackend}: clients converge through one relay`,
        async () => {
          const relay = await testRelay();
          const { db: first } = await createTestDB(firstBackend);
          const { db: second } = await createTestDB(secondBackend);
          await first.insert("notes", { id: "😀", title: "Original", done: false });
          await second.insert("notes", {
            id: "\ud800",
            title: "Lone surrogate",
            object: { b: 2, a: null },
          });
          await syncWith(relay, first["~sync"]);
          await syncWith(relay, second["~sync"]);
          await syncWith(relay, first["~sync"]);
          await first.update("notes", "😀", { title: "Edited" });
          await second.update("notes", "😀", { done: true });
          await first.insert("notes", { id: "deleted", title: "Gone" });
          await first.delete("notes", "deleted");
          await syncWith(relay, first["~sync"]);
          await syncWith(relay, second["~sync"]);
          await syncWith(relay, first["~sync"]);
          expect((await first.query("notes")).data).toEqual<unknown>([
            { id: "\ud800", title: "Lone surrogate", object: { a: null, b: 2 } },
            { id: "😀", title: "Edited", done: true },
          ]);
          expect((await second.query("notes")).data).toEqual((await first.query("notes")).data);
          expect(await readState(first)).toEqual(await readState(second));
        },
      );
    }
});
