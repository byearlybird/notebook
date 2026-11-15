import * as ids from "@byearlybird/starling-protocol/test-utils";
import { expect, test, vi } from "vite-plus/test";
import { collection, createDB } from "./database";
import { s } from "./schema";
import { SyncUpdateRequiredError } from "./sync";
import { openMemoryDatabase } from "./storage-memory";
import { testRelay } from "@byearlybird/starling-server/test-utils";
import type { TestRelay } from "@byearlybird/starling-server/test-utils";
import { createSyncClient } from "./sync-client";
import type { SyncTransport } from "./sync-client";
import { sealed, testAccountKey } from "./test-utils";

// The client's scheduling against a relay in this process. HTTP itself is
// covered by http-transport.test.ts, and merge rules by sync.test.ts.

const todoSchema = s.object({ id: s.string(), title: s.string(), completed: s.boolean() });
const labelSchema = s.object({ id: s.string(), name: s.string() });
const unboundDB = async (storage = openMemoryDatabase()) =>
  createDB({
    storage,
    collections: {
      todos: collection({ schema: todoSchema, key: "id" }),
      labels: collection({ schema: labelSchema, key: "id" }),
    },
  });
/** A database already bound to "space", so a first sync changes nothing beyond what it exchanges. */
const newDB = async () => {
  const db = await unboundDB();
  await db["~sync"].bindSpace(ids.spaceID("space"));
  return db;
};
/** Everything sync could change locally. */
const localState = async (db: Awaited<ReturnType<typeof newDB>>) => ({
  todos: await db.query("todos"),
  position: await db["~sync"].getSyncPosition(),
  pending: await db["~sync"].readPendingTransactions(100),
});
const todo = (id: string, title = id) => ({ id, title, completed: false });
const accountKey = await testAccountKey();
/** Another device's push creating a todo in "space". */
const remoteCreate = async (relay: TestRelay, mutationID: number, id: string, epoch = 1) =>
  relay.push({
    deviceID: "remote",
    mutationID,
    epoch,
    records: [
      await sealed(
        accountKey,
        {
          spaceID: "space",
          deviceID: "remote",
          mutationID,
          epoch,
          collection: "todos",
          entityID: id,
        },
        JSON.stringify({ collection: "todos", entityID: id, value: todo(id) }),
      ),
    ],
  });
/** The epochs of the relay's records, in version order. */
const loggedEpochs = async (relay: TestRelay) =>
  (await relay.pull("observer", 0)).records.map(({ epoch }) => epoch);
/** How many records the relay holds. */
const logged = async (relay: TestRelay) => (await loggedEpochs(relay)).length;

type LinkState = "online" | "offline" | "hanging";
/**
 * Connects clients to a relay in this process. Each connection counts its requests, and can go offline or hang,
 * ignoring cancellation, until released.
 */
function connector(relay: TestRelay) {
  return () => {
    const hanging: (() => void)[] = [];
    async function reach() {
      link.requests++;
      if (link.state === "offline") throw new Error("Offline");
      if (link.state === "hanging") await new Promise<void>((resolve) => hanging.push(resolve));
    }
    const transport: SyncTransport = {
      // The relay's parser leaves out the space ID, which the route reads.
      push: async (request) => {
        await reach();
        return relay.push(request);
      },
      pull: async ({ deviceID, after, limit }) => {
        await reach();
        return relay.pull(deviceID, after, limit);
      },
    };
    const link = {
      requests: 0,
      state: "online" as LinkState,
      release() {
        link.state = "online";
        for (const resume of hanging.splice(0)) resume();
      },
      transport,
    };
    return link;
  };
}
const connect = async () => connector(await testRelay())();

/** Waits for a condition that may need storage and timers to settle. */
async function eventually(condition: () => boolean | Promise<boolean>) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Condition was not met");
}
/** Gives work that should not happen a chance to. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 20));

test("the first sync binds the database to its space, and a database bound to another space never syncs", async () => {
  const link = await connect();
  const db = await unboundDB();
  try {
    expect((await db["~sync"].getSyncPosition()).spaceID).toBeNull();
    await createSyncClient(db, {
      accountKey,
      spaceID: ids.spaceID("first"),
      transport: link.transport,
    }).sync();
    expect((await db["~sync"].getSyncPosition()).spaceID).toBe("first");
    await expect(
      createSyncClient(db, {
        accountKey,
        spaceID: ids.spaceID("second"),
        transport: link.transport,
      }).sync(),
    ).rejects.toThrow("syncs with space first");
    expect(link.requests).toBe(1);
  } finally {
    await db.close();
  }
});

/** A record as a pull returns it, before its payload is checked. */
const remoteRow = {
  label: "label-1",
  version: 1,
  deviceID: "x",
  mutationID: 1,
  epoch: 1,
  format: 3,
  keyID: accountKey.keyID,
  payload: "opaque",
};

test("invalid transport results reject without changing local data", async () => {
  const { transport } = await connect();
  const db = await newDB();
  const pullReturning = (fields: object): SyncTransport => ({
    ...transport,
    pull: async (request, signal) => ({
      ...((await transport.pull(request, signal)) as object),
      ...fields,
    }),
  });
  try {
    await db.insert("todos", todo("local"));
    const before = await localState(db);
    for (const broken of [
      { ...transport, push: async () => "accepted" },
      { ...transport, push: async () => ({ epoch: 0 }) },
      { ...transport, pull: async () => [] },
      { ...transport, push: async () => ({ kind: "applied" }) },
      pullReturning({ records: {} }),
      pullReturning({ from: 7 }),
      pullReturning({ cursor: -1 }),
      pullReturning({ acknowledged: -1 }),
      pullReturning({ cursor: 1, records: [{ ...remoteRow, payload: 5 }] }),
      pullReturning({ cursor: 1, records: [{ ...remoteRow, label: undefined }] }),
      // A page ends at its last record.
      pullReturning({ cursor: 2, records: [remoteRow] }),
    ]) {
      await expect(
        createSyncClient(db, {
          accountKey,
          spaceID: ids.spaceID("space"),
          transport: broken,
        }).sync(),
      ).rejects.toThrow(/Invalid sync/);
      expect(await localState(db)).toEqual(before);
    }
  } finally {
    await db.close();
  }
});

test("a hanging request times out even when the transport ignores cancellation, and its late answer changes nothing", async () => {
  const relay = await testRelay();
  const link = connector(relay)();
  const db = await newDB();
  try {
    await db.insert("todos", todo("local"));
    const before = await localState(db);
    await expect(
      createSyncClient(db, {
        accountKey,
        spaceID: ids.spaceID("space"),
        // The attempt's first pull is answered; the push after it hangs.
        transport: {
          ...link.transport,
          pull: async (request, signal) => {
            const page = await link.transport.pull(request, signal);
            link.state = "hanging";
            return page;
          },
        },
        // The deadline runs from the attempt's start, so it must outlast the local reads and
        // encryption before the request, or the attempt times out before anything hangs.
        timeoutMs: 250,
      }).sync(),
    ).rejects.toThrow("Sync attempt timed out");
    expect(link.requests).toBe(2);
    link.release();
    await eventually(async () => (await logged(relay)) === 1);
    expect(await localState(db)).toEqual(before);
    await createSyncClient(db, {
      accountKey,
      spaceID: ids.spaceID("space"),
      transport: link.transport,
    }).sync();
    expect(await db["~sync"].readPendingTransactions(10)).toEqual([]);
  } finally {
    await db.close();
  }
});

test("the deadline applies to each request, so an attempt of several requests may outlast it", async () => {
  const relay = await testRelay();
  await remoteCreate(relay, 1, "remote");
  const link = connector(relay)();
  const slow = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const db = await newDB();
  try {
    await db.insert("todos", todo("local"));
    // A push and a pull, each well within the deadline, that together pass it.
    await createSyncClient(db, {
      accountKey,
      spaceID: ids.spaceID("space"),
      transport: {
        ...link.transport,
        push: async (request, signal) => (await slow(550), link.transport.push(request, signal)),
        pull: async (request, signal) => (await slow(550), link.transport.pull(request, signal)),
      },
      // Each request leaves ~450ms for local SQLite work, which a cold engine on CI makes slow;
      // 100ms was not enough there.
      timeoutMs: 1000,
    }).sync();
    expect((await db.query("todos")).map(({ id }) => id).sort()).toEqual(["local", "remote"]);
  } finally {
    await db.close();
  }
});

test("a newer epoch in the space stops sync, applying nothing, and later syncs make no request", async () => {
  const relay = await testRelay();
  await remoteCreate(relay, 1, "readable");
  await remoteCreate(relay, 2, "newer", 2);
  const link = connector(relay)();
  const db = await newDB();
  const client = createSyncClient(db, {
    accountKey,
    spaceID: ids.spaceID("space"),
    transport: link.transport,
  });
  try {
    await db.insert("todos", todo("local"));
    await expect(client.sync()).rejects.toMatchObject({ epoch: 1, requiredEpoch: 2 });
    expect(client.status.kind).toBe("update-required");
    // The refused change stays pending, and nothing from the pull applied.
    expect(await db["~sync"].readPendingTransactions(10)).toHaveLength(1);
    expect((await db.query("todos")).map(({ id }) => id)).toEqual(["local"]);
    const requests = link.requests;
    await expect(client.sync()).rejects.toBeInstanceOf(SyncUpdateRequiredError);
    expect(link.requests).toBe(requests);
  } finally {
    await db.close();
  }
});

test("background sync stops once an update is required, even when restarted, and local use continues", async () => {
  const relay = await testRelay();
  await remoteCreate(relay, 1, "newer", 2);
  const link = connector(relay)();
  const db = await newDB();
  const client = createSyncClient(db, {
    accountKey,
    spaceID: ids.spaceID("space"),
    transport: link.transport,
  });
  let stop = client.start();
  try {
    await eventually(() => client.status.kind === "update-required");
    const requests = link.requests;
    await db.insert("todos", todo("local"));
    // Only a newer build of the app can sync again.
    stop();
    stop = client.start();
    await pause();
    expect(link.requests).toBe(requests);
    expect(client.status.kind).toBe("update-required");
    expect(await db.get("todos", "local")).toEqual(todo("local"));
  } finally {
    stop();
    await db.close();
  }
});

test("background sync retries failures, follows local changes in every collection, and stops cleanly", async () => {
  const relay = await testRelay();
  const link = connector(relay)();
  link.state = "offline";
  const db = await newDB();
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  const client = createSyncClient(db, {
    accountKey,
    spaceID: ids.spaceID("space"),
    transport: link.transport,
  });
  let stop = client.start();
  try {
    expect(() => client.start()).toThrow("already running");
    await eventually(() => client.status.kind === "retrying");
    expect(client.status).toMatchObject({ error: new Error("Offline"), failures: 1 });
    // sync() skips the scheduled retry delay, and its failures reject.
    await expect(client.sync()).rejects.toThrow("Offline");
    link.state = "online";
    await client.sync();
    expect(client.status.kind).toBe("idle");

    await db.insert("todos", todo("a"));
    await eventually(async () => (await logged(relay)) === 1);
    await db.insert("labels", { id: "bug", name: "Bug" });
    await eventually(async () => (await logged(relay)) === 2);

    stop();
    expect(client.status).toEqual({ kind: "stopped" });
    const requests = link.requests;
    await db.insert("todos", todo("after"));
    await pause();
    expect(link.requests).toBe(requests);
    // A stopped client can start again.
    stop = client.start();
    await eventually(async () => (await logged(relay)) === 3);
  } finally {
    stop();
    warning.mockRestore();
    await db.close();
  }
});

test("stopping cancels a hanging attempt and a queued one, and nothing they fetched is applied", async () => {
  const relay = await testRelay();
  await remoteCreate(relay, 1, "late");
  const link = connector(relay)();
  link.state = "hanging";
  const db = await newDB();
  const client = createSyncClient(db, {
    accountKey,
    spaceID: ids.spaceID("space"),
    transport: link.transport,
  });
  const stop = client.start();
  try {
    await eventually(() => link.requests === 1);
    const queued = client.sync();
    stop();
    await expect(queued).rejects.toThrow();
    link.release();
    await pause();
    expect(link.requests).toBe(1);
    expect(await db.query("todos")).toEqual([]);
    expect(client.status.kind).toBe("stopped");
  } finally {
    stop();
    await db.close();
  }
});

test("sync() joins an attempt that has not begun, and otherwise waits for a follow-up that sends earlier changes", async () => {
  const relay = await testRelay();
  const link = connector(relay)();
  link.state = "hanging";
  const db = await newDB();
  const client = createSyncClient(db, {
    accountKey,
    spaceID: ids.spaceID("space"),
    transport: link.transport,
  });
  try {
    const first = client.sync();
    expect(client.sync()).toBe(first);
    await eventually(() => link.requests === 1);
    expect(client.status.kind).toBe("syncing");
    await db.insert("todos", todo("during"));
    const followUp = client.sync();
    expect(followUp).not.toBe(first);
    link.release();
    await first;
    // The first attempt may send the change itself, once its hanging pull is answered; the
    // follow-up is what promises it.
    await followUp;
    expect(await logged(relay)).toBe(1);
    // Without start, status returns to stopped rather than idle.
    expect(client.status.kind).toBe("stopped");
  } finally {
    await db.close();
  }
});

test("storage restored from before its device's last push syncs as a new device, and its later writes reach the relay", async () => {
  const relay = await testRelay();
  const connect = connector(relay);
  const syncNow = (db: Awaited<ReturnType<typeof newDB>>) =>
    createSyncClient(db, {
      accountKey,
      spaceID: ids.spaceID("space"),
      transport: connect().transport,
    }).sync();
  const original = await newDB();
  const restoredStorage = openMemoryDatabase();
  const restored = await unboundDB(restoredStorage);
  try {
    await syncNow(original);
    const backup = await original["~sync"].getSyncPosition();
    await original.insert("todos", todo("before"));
    await syncNow(original);
    // What restoring a backup leaves: the device ID and counters of before that push.
    await restoredStorage.exec("INSERT OR REPLACE INTO meta VALUES ('sync', ?)", [
      JSON.stringify({
        spaceID: backup.spaceID,
        deviceID: backup.deviceID,
        nextMutationID: 1,
        pushedThrough: 0,
        cursor: backup.cursor,
      }),
    ]);
    // Takes the mutation ID the relay already holds from this device.
    await restored.insert("todos", todo("after"));
    await syncNow(restored);
    expect((await restored.query("todos")).map(({ id }) => id).sort()).toEqual(["after", "before"]);
    expect(await restored["~sync"].readPendingTransactions(10)).toEqual([]);
    expect(await logged(relay)).toBe(2);
    expect((await restored["~sync"].getSyncPosition()).deviceID).not.toBe(backup.deviceID);
  } finally {
    await original.close();
    await restored.close();
  }
});
