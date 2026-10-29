import * as ids from "@byearlybird/starling-protocol/test-utils";
import { expect, test, vi } from "vite-plus/test";
import { collection, createDB, s, SyncUpdateRequiredError } from "./database";
import { openDatabase } from "@byearlybird/sqlite";
import { testRelay } from "@byearlybird/starling-server/test-utils";
import type { TestRelay } from "@byearlybird/starling-server/test-utils";
import type { FeedMessage } from "@byearlybird/starling-protocol/sync";
import { createSyncClient } from "./sync-client";
import type { SyncTransport } from "./sync-client";
import type { LockManagerLike } from "./leader";
import { sealed, testAccountKey } from "./test-utils";

// The client's scheduling against a relay in this process. HTTP itself is
// covered by http-transport.test.ts, and merge rules by sync.test.ts.

const todoSchema = s.object({ id: s.string(), title: s.string(), completed: s.boolean() });
const labelSchema = s.object({ id: s.string(), name: s.string() });
const unboundDB = async () =>
  createDB({
    storage: await openDatabase(":memory:"),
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
  pending: await db["~sync"].readPendingTransactions(0, 100),
});
const todo = (id: string, title = id) => ({ id, title, completed: false });
const accountKey = await testAccountKey();
/** Another device's transaction creating a todo, as it would send it to "space". */
const remoteCreate = (mutationID: number, id: string, epoch = 1) =>
  sealed(
    accountKey,
    { spaceID: "space", deviceID: "remote", mutationID, epoch },
    JSON.stringify({
      mutations: [{ kind: "create", collection: "todos", entityID: id, value: todo(id) }],
    }),
  );
/** The epochs of the relay's log, read by a device that sent none of it. */
const loggedEpochs = async (relay: TestRelay) =>
  (await relay.pull("observer", 0)).entries.map((entry) => "epoch" in entry && entry.epoch);
const logged = async (relay: TestRelay) => (await loggedEpochs(relay)).length;

type LinkState = "online" | "offline" | "hanging";
/**
 * Connects clients to a relay in this process, with one change feed for all of
 * them. Each connection counts its requests, and can go offline or hang,
 * ignoring cancellation, until released.
 */
function connector(relay: TestRelay) {
  const feeds = new Set<(message: FeedMessage) => void>();
  return () => {
    const hanging: (() => void)[] = [];
    async function reach() {
      link.requests++;
      if (link.state === "offline") throw new Error("Offline");
      if (link.state === "hanging") await new Promise<void>((resolve) => hanging.push(resolve));
    }
    const transport: SyncTransport = {
      push: async ({ deviceID, mutations }) => {
        await reach();
        const result = await relay.push(deviceID, mutations);
        if (result.appended) for (const feed of feeds) feed({ kind: "head", head: result.head });
        return result;
      },
      pull: async ({ deviceID, after, limit }) => {
        await reach();
        return relay.pull(deviceID, after, limit);
      },
      events(_spaceID, onMessage, onConnection) {
        feeds.add(onMessage);
        onConnection(true);
        return () => {
          feeds.delete(onMessage);
        };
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
      pullReturning({ entries: {} }),
      pullReturning({ from: 7 }),
      pullReturning({ cursor: -1 }),
      pullReturning({
        entries: [
          {
            kind: "entry",
            seq: 1,
            deviceID: "x",
            mutationID: 1,
            epoch: 1,
            format: 1,
            keyID: accountKey.keyID,
            payload: 5,
          },
        ],
      }),
      pullReturning({
        entries: [
          {
            seq: 1,
            deviceID: "x",
            mutationID: 1,
            epoch: 1,
            format: 1,
            keyID: accountKey.keyID,
            payload: "opaque",
          },
        ],
      }),
      // Only our own entries may omit their payload.
      pullReturning({ entries: [{ kind: "own-entry", seq: 1, deviceID: "x", mutationID: 1 }] }),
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
    link.state = "hanging";
    await expect(
      createSyncClient(db, {
        accountKey,
        spaceID: ids.spaceID("space"),
        transport: link.transport,
        timeoutMs: 10,
      }).sync(),
    ).rejects.toThrow("Sync attempt timed out");
    link.release();
    await eventually(async () => (await logged(relay)) === 1);
    expect(link.requests).toBe(1);
    expect(await localState(db)).toEqual(before);
    await createSyncClient(db, {
      accountKey,
      spaceID: ids.spaceID("space"),
      transport: link.transport,
    }).sync();
    expect(await db["~sync"].readPendingTransactions(0, 10)).toEqual([]);
  } finally {
    await db.close();
  }
});

test("the deadline applies to each request, so an attempt of several requests may outlast it", async () => {
  const relay = await testRelay();
  await relay.push("remote", [await remoteCreate(1, "remote")]);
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
        push: async (request, signal) => (await slow(150), link.transport.push(request, signal)),
        pull: async (request, signal) => (await slow(150), link.transport.pull(request, signal)),
      },
      // Each request leaves room for local SQLite work, which a cold wasm engine makes slow.
      timeoutMs: 250,
    }).sync();
    expect((await db.query("todos")).map(({ id }) => id).sort()).toEqual(["local", "remote"]);
  } finally {
    await db.close();
  }
});

test("a newer epoch in the log stops sync after applying what this client can read, and later syncs make no request", async () => {
  const relay = await testRelay();
  await relay.push(
    "remote",
    await Promise.all([remoteCreate(1, "readable"), remoteCreate(2, "newer", 2)]),
  );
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
    // The refused change stays pending, and only the entry before the newer epoch applied.
    expect(await db["~sync"].readPendingTransactions(0, 10)).toHaveLength(1);
    expect((await db.query("todos")).map(({ id }) => id)).toEqual(["local", "readable"]);
    const requests = link.requests;
    await expect(client.sync()).rejects.toBeInstanceOf(SyncUpdateRequiredError);
    expect(link.requests).toBe(requests);
  } finally {
    await db.close();
  }
});

test("background sync stops once an update is required, even when restarted, and local use continues", async () => {
  const relay = await testRelay();
  await relay.push("remote", [await remoteCreate(1, "newer", 2)]);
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
    // Only a reload brings code that can sync again.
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

test("a client sends nothing from a newer epoch's tab, and reports that it must update", async () => {
  const relay = await testRelay();
  const link = connector(relay)();
  const storage = await openDatabase(":memory:");
  const collections = {
    todos: collection({ schema: todoSchema, key: "id" }),
    labels: collection({ schema: labelSchema, key: "id" }),
  };
  const old = createDB({ storage, collections });
  const updated = createDB({ storage, collections, epoch: 2 });
  const client = createSyncClient(old, {
    accountKey,
    spaceID: ids.spaceID("space"),
    transport: link.transport,
  });
  try {
    await old.insert("todos", todo("old"));
    await updated.insert("todos", todo("new"));
    await expect(client.sync()).rejects.toMatchObject({ epoch: 1, requiredEpoch: 2 });
    expect(await loggedEpochs(relay)).toEqual([1]);
    expect(client.status.kind).toBe("update-required");
  } finally {
    await old.close();
    await updated.close();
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
    expect(client.status).toMatchObject({ error: new Error("Offline") });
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

test("a running client syncs when the change feed announces another client's push", async () => {
  const connectTo = connector(await testRelay());
  const [listener, writer] = [await newDB(), await newDB()];
  const listening = createSyncClient(listener, {
    accountKey,
    spaceID: ids.spaceID("space"),
    transport: connectTo().transport,
  });
  const stop = listening.start();
  try {
    await eventually(() => listening.status.kind === "idle");
    await writer.insert("todos", todo("a"));
    await createSyncClient(writer, {
      accountKey,
      spaceID: ids.spaceID("space"),
      transport: connectTo().transport,
    }).sync();
    // Well before the next poll.
    await eventually(async () => (await listener.get("todos", "a")) !== undefined);
  } finally {
    stop();
    await listener.close();
    await writer.close();
  }
});

test("stopping cancels a hanging attempt and a queued one, and nothing they fetched is applied", async () => {
  const relay = await testRelay();
  await relay.push("remote", [await remoteCreate(1, "late")]);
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
    expect(await logged(relay)).toBe(0);
    await followUp;
    expect(await logged(relay)).toBe(1);
    // Without start, status returns to stopped rather than idle.
    expect(client.status.kind).toBe("stopped");
  } finally {
    await db.close();
  }
});

/** Like navigator.locks: one holder per name, and the others wait their turn or give up when aborted. */
function fakeLocks(): LockManagerLike {
  const tails = new Map<string, Promise<unknown>>();
  return {
    request(name, { signal }, callback) {
      const previous = tails.get(name) ?? Promise.resolve();
      const granted = new Promise<void>((resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
        void previous.then(() => resolve());
      });
      const held = granted.then(() => callback());
      tails.set(name, Promise.all([previous, held.catch(() => {})]));
      return held;
    },
  };
}

/** Database handles on one shared storage, like tabs of one browser. */
async function tabs(count: number, epochs: number[] = []) {
  const name = `tabs-${crypto.randomUUID()}`;
  const collections = {
    todos: collection({ schema: todoSchema, key: "id" }),
    labels: collection({ schema: labelSchema, key: "id" }),
  };
  // One database for every tab, as tabs share one SQLite file; each handle's close leaves it open.
  const database = await openDatabase(":memory:");
  return Array.from({ length: count }, (_, index) =>
    createDB({
      storage: { ...database, close: async () => {} },
      sharedName: name,
      collections,
      epoch: epochs[index] ?? 1,
    }),
  );
}

test("one client per shared storage syncs, the others share its status, and one takes over when it stops", async () => {
  const relay = await testRelay();
  const connectTo = connector(relay);
  const locks = fakeLocks();
  const [a, b] = await tabs(2);
  const [linkA, linkB] = [connectTo(), connectTo()];
  const clientA = createSyncClient(a!, {
    accountKey,
    spaceID: ids.spaceID("space"),
    transport: linkA.transport,
    locks,
  });
  const clientB = createSyncClient(b!, {
    accountKey,
    spaceID: ids.spaceID("space"),
    transport: linkB.transport,
    locks,
  });
  const stopA = clientA.start();
  let stopB = () => {};
  try {
    await eventually(() => clientA.leader && clientA.status.kind === "idle");
    stopB = clientB.start();
    await eventually(() => clientB.status.kind === "idle");
    expect(clientB.leader).toBe(false);

    // The leader sends a follower's commits.
    await b!.insert("todos", todo("from-b"));
    await eventually(async () => (await logged(relay)) === 1);
    expect(linkB.requests).toBe(0);

    stopA();
    await eventually(() => clientB.leader);
    expect(clientA.status.kind).toBe("stopped");
    await a!.insert("todos", todo("from-a"));
    await eventually(async () => (await logged(relay)) === 2);
    expect(linkB.requests).toBeGreaterThan(0);
  } finally {
    stopA();
    stopB();
    await a!.close();
    await b!.close();
  }
});

test("a leader on an out-of-date epoch hands over to a newer client, and older followers learn they must update", async () => {
  const relay = await testRelay();
  await relay.push("newer-device", [
    await sealed(
      accountKey,
      { spaceID: "space", deviceID: "newer-device", mutationID: 1, epoch: 2 },
      JSON.stringify({ mutations: [] }),
    ),
  ]);
  const connectTo = connector(relay);
  const locks = fakeLocks();
  const [old, newer, otherOld] = await tabs(3, [1, 2, 1]);
  const clients = [old, newer, otherOld].map((db) =>
    createSyncClient(db!, {
      accountKey,
      spaceID: ids.spaceID("space"),
      transport: connectTo().transport,
      locks,
    }),
  );
  const [oldClient, newerClient, otherOldClient] = clients;
  const stops: (() => void)[] = [];
  try {
    // The old client leads first, finds a newer epoch in the log, and resigns.
    stops.push(oldClient!.start());
    await eventually(() => oldClient!.status.kind === "update-required");
    stops.push(newerClient!.start(), otherOldClient!.start());
    await eventually(() => newerClient!.leader && newerClient!.status.kind === "idle");
    // A client joining later learns from the newer leader's epoch.
    await eventually(() => otherOldClient!.status.kind === "update-required");
    expect(otherOldClient!.status).toMatchObject({
      kind: "update-required",
      error: { epoch: 1, requiredEpoch: 2 },
    });
    expect(oldClient!.leader).toBe(false);
    expect(otherOldClient!.leader).toBe(false);

    await newer!.insert("todos", todo("new"));
    await eventually(async () => (await logged(relay)) === 2);
  } finally {
    for (const stop of stops) stop();
    for (const db of [old, newer, otherOld]) await db!.close();
  }
});

test("without a lock manager, every started client leads", async () => {
  const [a, b] = await tabs(2);
  const connectTo = connector(await testRelay());
  const clients = [a, b].map((db) =>
    createSyncClient(db!, {
      accountKey,
      spaceID: ids.spaceID("space"),
      transport: connectTo().transport,
      locks: false,
    }),
  );
  const stops = clients.map((client) => client.start());
  try {
    await eventually(() =>
      clients.every((client) => client.leader && client.status.kind === "idle"),
    );
  } finally {
    for (const stop of stops) stop();
    await a!.close();
    await b!.close();
  }
});

test("a newer client waiting behind an out-of-date leader takes over when it resigns", async () => {
  const relay = await testRelay();
  await relay.push("newer-device", [
    await sealed(
      accountKey,
      { spaceID: "space", deviceID: "newer-device", mutationID: 1, epoch: 2 },
      JSON.stringify({ mutations: [] }),
    ),
  ]);
  const connectTo = connector(relay);
  const locks = fakeLocks();
  const [old, newer, otherOld] = await tabs(3, [1, 2, 1]);
  const clients = [old, newer, otherOld].map((db) =>
    createSyncClient(db!, {
      accountKey,
      spaceID: ids.spaceID("space"),
      transport: connectTo().transport,
      locks,
    }),
  );
  const stops = clients.map((client) => client.start());
  try {
    await eventually(() => clients[1]!.leader && clients[1]!.status.kind === "idle");
    await eventually(
      () =>
        clients[0]!.status.kind === "update-required" &&
        clients[2]!.status.kind === "update-required",
    );
    expect(clients.map((client) => client.leader)).toEqual([false, true, false]);
  } finally {
    for (const stop of stops) stop();
    for (const db of [old, newer, otherOld]) await db!.close();
  }
});
