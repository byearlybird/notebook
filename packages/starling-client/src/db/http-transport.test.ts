import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import * as ids from "@byearlybird/starling-protocol/test-utils";
import { expect, test, vi } from "vite-plus/test";
import { testSyncURL } from "@byearlybird/starling-server/test-utils";
import { collection, createDB, type } from "./database";
import { createMemoryStorage } from "./storage-memory";
import { createSyncClient } from "./sync-client";
import { RelayError, relayBase } from "../http";
import { httpTransport } from "./relay-http";
import type { FeedMessage } from "@byearlybird/starling-protocol/sync";
import { testAccountKey } from "./test-utils";

const accountKey = await testAccountKey();

// Clients syncing over real HTTP with the relay's routes, served by its test
// Worker in local workerd. `intercept` sees each request first, to write during
// an exchange. Merge rules and retries are covered by sync.test.ts.
const network: {
  fetch(
    input: Parameters<typeof fetch>[0],
    options?: Parameters<typeof fetch>[1],
  ): Promise<Response>;
} = globalThis;
const realFetch = globalThis.fetch;

function interceptRequests(
  intercept: (request: Request, forward: () => Promise<Response>) => Promise<Response>,
) {
  return vi.spyOn(network, "fetch").mockImplementation(async (input, options) => {
    const request = new Request(input, options);
    return intercept(request, () => realFetch(request));
  });
}

type Todo = { id: string; title: string; completed: boolean };
async function client() {
  return createDB({
    storage: await createMemoryStorage(),
    collections: { todos: collection({ schema: type<Todo>(), key: "id" }) },
  });
}
const todo = (id: string, title = id) => ({ id, title, completed: false });
const sync = (db: Awaited<ReturnType<typeof client>>, spaceID: SpaceID) =>
  createSyncClient(db, {
    accountKey,
    spaceID,
    transport: httpTransport({ url: testSyncURL() }),
  }).sync();

test("clients converge over HTTP with field-level merges and permanent deletion", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  const [first, second] = [await client(), await client()];
  const syncAll = async () => {
    for (const db of [first, second, first]) await sync(db, spaceID);
  };
  try {
    await first.insert("todos", todo("a", "Original"));
    await second.insert("todos", todo("b"));
    await expect(
      createSyncClient(first, {
        accountKey,
        spaceID,
        transport: httpTransport({ url: "http://127.0.0.1:1/api/sync" }),
      }).sync(),
    ).rejects.toThrow();
    await syncAll();
    expect((await second.query("todos")).data).toEqual([todo("a", "Original"), todo("b")]);

    await first.update("todos", "a", { title: "Renamed" });
    await second.update("todos", "a", { completed: true });
    await second.update("todos", "b", { title: "Edited offline" });
    await first.delete("todos", "b");
    await syncAll();
    for (const db of [first, second]) {
      expect((await db.query("todos")).data).toEqual([
        { id: "a", title: "Renamed", completed: true },
      ]);
      await expect(db.insert("todos", todo("b"))).rejects.toThrow("cannot be reused");
    }
    expect((await first.query("todos")).data).toEqual((await second.query("todos")).data);
  } finally {
    await first.close();
    await second.close();
  }
});

test("the change feed announces another client's push", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  const [writer, listener] = [await client(), await client()];
  let connected = false;
  const messages: FeedMessage[] = [];
  const disconnect = httpTransport({ url: testSyncURL() }).events!(
    spaceID,
    (message) => {
      messages.push(message);
    },
    (value) => {
      connected = value;
    },
  );
  const waitFor = async (done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
  };
  try {
    await waitFor(() => connected);
    expect(connected).toBe(true);
    await writer.insert("todos", todo("a"));
    await sync(writer, spaceID);
    await waitFor(() => messages.length === 1);
    expect(messages).toEqual([{ kind: "head", head: 1 }]);
    await sync(listener, spaceID);
    expect(await listener.get("todos", "a")).toEqual(todo("a"));
  } finally {
    disconnect();
    await writer.close();
    await listener.close();
  }
});

test("subsequent syncs converge when writes happen during synchronization", async () => {
  const spaceID = ids.spaceID(crypto.randomUUID());
  const [first, second] = [await client(), await client()];
  let injectWrite = true;
  const fetchSpy = interceptRequests(async (request, forward) => {
    if (request.method === "POST" && injectWrite) {
      injectWrite = false;
      await first.insert("todos", todo("during", "During exchange"));
    }
    return forward();
  });
  try {
    await first.insert("todos", todo("before", "Before exchange"));
    await sync(first, spaceID);
    expect(await first["~sync"].readPendingTransactions(0, 10)).toHaveLength(1);

    await sync(first, spaceID);
    await sync(second, spaceID);
    expect((await second.query("todos")).data.map((item) => item.id)).toEqual(["before", "during"]);
    expect((await first.query("todos")).data).toEqual((await second.query("todos")).data);
  } finally {
    fetchSpy.mockRestore();
    await first.close();
    await second.close();
  }
});

test("a refused sync request rejects with a RelayError carrying the relay's message", async () => {
  const spy = interceptRequests(async () =>
    Response.json({ error: "Sign in to sync" }, { status: 401 }),
  );
  try {
    const db = await client();
    await db.insert("todos", todo("a"));
    const refused = sync(db, ids.spaceID(crypto.randomUUID()));
    await expect(refused).rejects.toBeInstanceOf(RelayError);
    await expect(refused).rejects.toMatchObject({ status: 401, message: "Sign in to sync" });
  } finally {
    spy.mockRestore();
  }
});

test("a server's routes are below relay/ under its base, an absolute URL outside a web page", () => {
  expect(relayBase("https://api.example.com").href).toBe("https://api.example.com/relay/");
  expect(relayBase("https://api.example.com/sync/?x#y").href).toBe(
    "https://api.example.com/sync/relay/",
  );
  expect(() => relayBase()).toThrow("needs a web page");
  expect(() => relayBase("/sync")).toThrow("needs a web page");
});
