import { mkdtempSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vite-plus/test";
import { httpRelay } from "./db/relay-http";
import { relayBase } from "./db/http";
import { ada } from "./test-utils";
import { fileStore, localSessionCache, memoryStorage, nodeDevice, storedTokens } from "./node";

// On plain Node, as a CLI runs: no DOM, Node's own WebSocket and file system.

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});
function tempDirectory() {
  const directory = mkdtempSync(join(tmpdir(), "starling-node-"));
  directories.push(directory);
  return join(directory, "app");
}

test("the change feed sends a token session's bearer token, which Node's WebSocket can", async () => {
  const server = createServer();
  const upgraded = new Promise<string | undefined>((resolve) =>
    server.on("upgrade", (request, socket) => {
      resolve(request.headers.authorization);
      socket.destroy();
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const relay = httpRelay({
      url: relayBase(`http://127.0.0.1:${port}`),
      credentials: { kind: "token", tokens: { read: () => "token-ada", write: () => {} } },
    });
    if (!relay.events) throw new Error("The HTTP relay has a change feed");
    const stop = relay.events(
      ada.spaceID,
      () => {},
      () => {},
    );
    try {
      expect(await upgraded).toBe("Bearer token-ada");
    } finally {
      stop();
    }
  } finally {
    server.close();
  }
});

test("a CLI's session and token outlast the process in files only the user can read, and a reset removes the session but not the token", async () => {
  const directory = tempDirectory();
  const store = fileStore(directory);
  const session = localSessionCache(store, "session");
  const tokens = storedTokens(store, "token");
  expect(session.read()).toBeNull();
  expect(tokens.read()).toBeNull();

  session.write({ account: ada });
  tokens.write("token-ada");
  const reopened = fileStore(directory);
  expect(localSessionCache(reopened, "session").read()).toEqual({ account: ada });
  expect(storedTokens(reopened, "token").read()).toBe("token-ada");
  expect(statSync(directory).mode & 0o777).toBe(0o700);
  expect(statSync(join(directory, "token")).mode & 0o777).toBe(0o600);

  let restarts = 0;
  await nodeDevice(memoryStorage(), session, () => restarts++).resetLocalData();
  expect(restarts).toBe(1);
  expect(session.read()).toBeNull();
  expect(tokens.read()).toBe("token-ada");
  tokens.write(null);
  expect(tokens.read()).toBeNull();
});
