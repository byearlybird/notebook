import * as ids from "@byearlybird/starling-protocol/test-utils";
import { expect, test } from "vite-plus/test";
import { testRelay } from "@byearlybird/starling-server/test-utils";
import type { TestRelay } from "@byearlybird/starling-server/test-utils";
import type { FeedMessage } from "@byearlybird/starling-protocol/sync";
import { collection, s } from "./database";
import type { Relay } from "./relay-http";
import { openSpace, openTestSpace, referencedBlobs } from "./space";
import { SpaceMismatchError } from "./sync";
import { createFileRef } from "./encryption";
import { testAccountKey } from "./test-utils";

const accountKey = await testAccountKey();
import type { StorageAdapter, StorageDescriptor } from "./storage";
import { createMemoryStorage } from "./storage-memory";

const collections = {
  todos: collection({ schema: s.object({ id: s.string(), title: s.string() }), key: "id" }),
};

/** Storage that reopens the same adapter, as IndexedDB reopens the same database; closing it is a no-op until `dispose`. */
async function reopenableStorage(): Promise<StorageDescriptor & { dispose(): Promise<void> }> {
  const adapter = await createMemoryStorage();
  const kept: StorageAdapter = { ...adapter, close: async () => {} };
  return { open: async () => kept, dispose: () => adapter.close() };
}

// One harness call at a time across the file: with calls from several spaces
// in flight together, one sometimes never settles and the harness then hangs
// on close.
let tail: Promise<unknown> = Promise.resolve();
function serial<T>(call: () => Promise<T>): Promise<T> {
  const run = tail.then(call);
  tail = run.catch(() => {});
  return run;
}

const s1 = ids.spaceID("s1");

/** A relay whose sync goes to the real test relay, one log per space. */
async function fakeRelay() {
  const logs = new Map<string, Promise<TestRelay>>();
  const log = (spaceID: string) => {
    if (!logs.has(spaceID))
      logs.set(
        spaceID,
        serial(() => testRelay()),
      );
    return logs.get(spaceID)!;
  };
  const feeds = new Set<(message: FeedMessage) => void>();
  const relay: Relay = {
    async push({ spaceID, deviceID, mutations }) {
      const space = await log(spaceID);
      const result = await serial(() => space.push(deviceID, mutations));
      if (result.appended) for (const feed of feeds) feed({ kind: "head", head: result.head });
      return result;
    },
    async pull({ spaceID, deviceID, after, limit }) {
      const space = await log(spaceID);
      return serial(() => space.pull(deviceID, after, limit));
    },
    events(_spaceID, onMessage, onConnection) {
      feeds.add(onMessage);
      onConnection(true);
      return () => {
        feeds.delete(onMessage);
      };
    },
  };
  return { relay, log };
}

async function eventually(condition: () => boolean | Promise<boolean>) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Condition was not met");
}

test("a space keeps data before sync starts, then syncs until it stops", async () => {
  const { relay } = await fakeRelay();
  const storage = await reopenableStorage();
  const a = await openSpace({ relay, storage, collections });
  const b = await openSpace({ relay, storage: await reopenableStorage(), collections });
  try {
    expect(a.status).toEqual({ kind: "stopped" });
    await a.insert("todos", { id: "t1", title: "Offline note" });
    expect(await a.hasPendingChanges()).toBe(true);
    await expect(a.syncNow()).rejects.toThrow("startSync");

    const statuses: string[] = [];
    a.onStatus((status) => statuses.push(status.kind));
    await Promise.all([a.startSync(accountKey, s1), a.startSync(accountKey, s1)]);
    await b.startSync(accountKey, s1);
    await eventually(async () => (await b.get("todos", "t1")) !== undefined);
    await eventually(async () => !(await a.hasPendingChanges()));
    expect(statuses).toContain("idle");

    a.stopSync();
    expect(a.status).toEqual({ kind: "stopped" });
    await a.insert("todos", { id: "t2", title: "Stays here" });
    await b.syncNow();
    expect(await b.get("todos", "t2")).toBeUndefined();
  } finally {
    await a.close();
    await b.close();
    await storage.dispose();
  }
});

test("a test space's received changes skip the schema, and keep it from ever syncing", async () => {
  const change = {
    kind: "create",
    collection: "todos",
    entityID: "t1",
    value: { id: "t1", title: 7 },
  } as const;
  const { relay } = await fakeRelay();
  const storage = await reopenableStorage();
  const space = await openTestSpace({ relay, storage, collections });
  try {
    await space.receive(change);
    expect(await space.get("todos", "t1")).toEqual(change.value);
    await expect(space.startSync(accountKey, s1)).rejects.toThrow(SpaceMismatchError);
    await space.close();
    const reopened = await openSpace({ relay, storage, collections });
    await expect(reopened.startSync(accountKey, s1)).rejects.toThrow(SpaceMismatchError);
    await reopened.close();
  } finally {
    await space.close();
    await storage.dispose();
  }
  const fresh = await reopenableStorage();
  const syncing = await openTestSpace({ relay, storage: fresh, collections });
  try {
    const started = syncing.startSync(accountKey, s1);
    await expect(syncing.receive(change)).rejects.toThrow("never syncs");
    await started;
  } finally {
    await syncing.close();
    await fresh.dispose();
  }
});

test("data that synced with one space never syncs with another", async () => {
  const { relay } = await fakeRelay();
  const storage = await reopenableStorage();
  const space = await openSpace({ relay, storage, collections });
  try {
    await space.startSync(accountKey, s1);
    space.stopSync();
    await expect(space.startSync(accountKey, ids.spaceID("s2"))).rejects.toThrow(
      SpaceMismatchError,
    );
    expect(space.status).toEqual({ kind: "stopped" });
    await space.startSync(accountKey, s1);
    expect(space.status.kind).not.toBe("stopped");
  } finally {
    await space.close();
    await storage.dispose();
  }
});

test("the relay receives only ciphertext", async () => {
  const { relay, log } = await fakeRelay();
  const a = await openSpace({ relay, storage: await reopenableStorage(), collections });
  const b = await openSpace({ relay, storage: await reopenableStorage(), collections });
  try {
    await a.insert("todos", { id: "t1", title: "Top secret" });
    await a.startSync(accountKey, s1);
    await b.startSync(accountKey, s1);
    await eventually(async () => (await b.get("todos", "t1")) !== undefined);
    const { entries } = await serial(async () => (await log("s1")).pull("observer", 0));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ format: 1, keyID: accountKey.keyID });
    expect(JSON.stringify(entries)).not.toContain("secret");
  } finally {
    await a.close();
    await b.close();
  }
});

test("stopping before a start finishes keeps sync stopped", async () => {
  const { relay } = await fakeRelay();
  const space = await openSpace({ relay, storage: await reopenableStorage(), collections });
  try {
    const started = space.startSync(accountKey, s1);
    space.stopSync();
    await started;
    expect(space.status).toEqual({ kind: "stopped" });
  } finally {
    await space.close();
  }
});

test("collections are named by string, and unknown names do not compile", async () => {
  const { relay } = await fakeRelay();
  const space = await openSpace({ relay, storage: await reopenableStorage(), collections });
  try {
    // @ts-expect-error: no such collection
    await expect(space.insert("labels", { id: "l1", title: "Nope" })).rejects.toThrow();
  } finally {
    await space.close();
  }
});

test("a reference moved between records while blobs are being found is still found", async () => {
  const adapter = await createMemoryStorage();
  const ref = createFileRef(1, "text/plain");
  const filler = Array.from({ length: 600 }, (_, i) => ({
    key: ["live", "docs", `m${String(i).padStart(3, "0")}`],
    value: { id: i },
  }));
  await adapter.write((tx) =>
    tx.putMany([...filler, { key: ["live", "docs", "z"], value: { file: ref } }]),
  );
  // Once the scan reads its first page, the reference moves from "z" to "a", which sorts before it.
  let moved: Promise<void> | undefined;
  const racing: StorageAdapter = {
    ...adapter,
    read: (run) =>
      adapter.read((tx) =>
        run({
          ...tx,
          scan: async (...args) => {
            const page = await tx.scan(...args);
            moved ??= adapter.write(async (writer) => {
              await writer.putMany([{ key: ["live", "docs", "a"], value: { file: ref } }]);
              await writer.removeMany([["live", "docs", "z"]]);
            });
            return page;
          },
        }),
      ),
  };
  expect(await referencedBlobs(racing)).toEqual(new Set([ref.blobID]));
  await moved;
  expect(await referencedBlobs(adapter)).toEqual(new Set([ref.blobID]));
  await adapter.close();
});
