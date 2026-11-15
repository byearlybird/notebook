import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll } from "vite-plus/test";
import { createTestHarness } from "wrangler";
import { API_PATH } from "@byearlybird/starling-protocol/routes";
import { parsePull, parsePush } from "@byearlybird/starling-protocol/sync";
import type {
  PullRequest,
  PullResult,
  PushRequest,
  PushResult,
} from "@byearlybird/starling-protocol/sync";
import { absurd, isRecord } from "@studio/utils";
import { valid } from "@byearlybird/starling-protocol/test-utils";

// Tests in Node that need a relay use the real one: the relay's test Worker
// (wrangler.relay-test.jsonc) runs in local workerd, and relay objects are called through
// the harness. Importing this module starts that Worker for the importing test file.
// Paths, not URLs: the DOM test environment replaces the global URL.
const harness = createTestHarness({
  workers: [
    {
      configPath: resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../wrangler.relay-test.jsonc",
      ),
    },
  ],
});
const worker = harness.getWorker("relay");
let serverURL: URL | undefined;
beforeAll(async () => {
  serverURL = (await harness.listen()).url;
}, 60_000);
afterAll(() => harness.close());

/** Where the test Worker serves its routes over HTTP, for `httpRelay`; every request is signed in as a user whose personal space is the one it names. */
export function testServerURL(): URL {
  if (!serverURL)
    throw new Error(
      "The test relay starts before the first test; call testServerURL inside a test",
    );
  return new URL(API_PATH, serverURL);
}

/** The relay's RPC methods, as the harness exposes them to Node. */
type SpaceStub = {
  push(request: PushRequest): Promise<PushResult>;
  pull(request: PullRequest): Promise<PullResult>;
};

/**
 * A new space, called as the Worker calls it: client input goes through the
 * protocol's parsers first, and a cursor ahead of its records rejects, as the HTTP
 * route refuses it.
 */
export async function testRelay() {
  const env = (await worker.getEnv()) as { SPACES: { getByName(name: string): SpaceStub } };
  const relay = env.SPACES.getByName(crypto.randomUUID());
  return {
    /** Pushes records, with `body` holding what a client posts; the route reads its space ID. */
    async push(body: unknown) {
      if (!isRecord(body)) throw new TypeError("A push is an object");
      return relay.push(valid(parsePush(body)));
    },
    async pull(deviceID: unknown, after: unknown, limit?: unknown) {
      const result = await relay.pull(valid(parsePull(deviceID, after, limit)));
      switch (result.kind) {
        case "page":
          return result.page;
        case "cursor-ahead":
          throw new Error(`Cursor is ahead of the space's records, whose head is ${result.head}`);
        default:
          return absurd(result);
      }
    },
  };
}
export type TestRelay = Awaited<ReturnType<typeof testRelay>>;
