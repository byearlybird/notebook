import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll } from "vite-plus/test";
import { createTestHarness } from "wrangler";
import { relayPath } from "@byearlybird/starling-protocol/routes";
import {
  parseCommit,
  parsePlan,
  parsePull,
  parsePush,
  parseReadLog,
  parseReadSegment,
  parseUpload,
} from "@byearlybird/starling-protocol/sync";
import type {
  CommitRequest,
  CommitResult,
  CompactionJob,
  JobResult,
  PlanRequest,
  PullRequest,
  PullResult,
  PushRequest,
  PushResult,
  ReadLogRequest,
  ReadLogResult,
  ReadSegmentRequest,
  ReadSegmentResult,
  UploadRequest,
} from "@byearlybird/starling-protocol/sync";
import { absurd } from "@studio/utils";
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

/** Where the test Worker serves sync over HTTP, for `httpTransport`; every request is signed in as a user whose personal space is the one it names. */
export function testSyncURL(): URL {
  return new URL("sync/", testRelayURL());
}

/** Where the test Worker serves the relay's routes, for `httpRelay`; its files go to the Worker's local bucket. */
export function testRelayURL(): URL {
  if (!serverURL)
    throw new Error("The test relay starts before the first test; call testRelayURL inside a test");
  return new URL(relayPath(), serverURL);
}

/** The relay's RPC methods, as the harness exposes them to Node. */
type SpaceStub = {
  push(request: PushRequest): Promise<PushResult>;
  pull(request: PullRequest): Promise<PullResult>;
  planCompaction(request: PlanRequest): Promise<{ job: CompactionJob | null }>;
  readLog(request: ReadLogRequest): Promise<ReadLogResult>;
  readSegment(request: ReadSegmentRequest): Promise<ReadSegmentResult>;
  uploadPart(request: UploadRequest): Promise<JobResult>;
  commitCompaction(request: CommitRequest): Promise<CommitResult>;
};

/**
 * A new space, called as the Worker calls it: client input goes through the
 * protocol's parsers first, and a cursor ahead of the log rejects, as the HTTP
 * route refuses it. The test Worker compacts after a few entries; see
 * `TEST_COMPACTION_POLICY` in `test-worker.ts`.
 */
export async function testRelay() {
  const env = (await worker.getEnv()) as { SPACES: { getByName(name: string): SpaceStub } };
  const relay = env.SPACES.getByName(crypto.randomUUID());
  const gone = (result: CommitResult) => {
    switch (result.kind) {
      case "ok":
        return;
      case "gone":
        throw new Error("This compaction job is no longer current");
      case "incomplete":
        throw new Error("Upload every part before committing");
      default:
        return absurd(result);
    }
  };
  return {
    async push(deviceID: unknown, mutations: unknown) {
      return relay.push(valid(parsePush(deviceID, mutations)));
    },
    async pull(
      deviceID: unknown,
      after: unknown,
      limit?: unknown,
      segment?: { end: unknown; applied: unknown },
    ) {
      const result = await relay.pull(valid(parsePull(deviceID, after, limit, segment)));
      switch (result.kind) {
        case "page":
          return result.page;
        case "cursor-ahead":
          throw new Error(`Cursor is ahead of the space's log, whose head is ${result.head}`);
        default:
          return absurd(result);
      }
    },
    async plan(epoch: unknown, keyID: unknown) {
      return relay.planCompaction(valid(parsePlan(epoch, keyID)));
    },
    async readLog(after: unknown, end: unknown, limit?: unknown) {
      return relay.readLog(valid(parseReadLog(after, end, limit)));
    },
    async readSegment(start: unknown, end: unknown, part: unknown) {
      const result = await relay.readSegment(valid(parseReadSegment(start, end, part)));
      switch (result.kind) {
        case "ok":
          return result.payload;
        case "gone":
          throw new Error("This segment no longer exists");
        default:
          return absurd(result);
      }
    },
    async upload(jobID: unknown, part: unknown, payload: unknown) {
      gone(await relay.uploadPart(valid(parseUpload(jobID, part, payload))));
    },
    async commit(jobID: unknown, parts: unknown, format: unknown) {
      gone(await relay.commitCompaction(valid(parseCommit(jobID, parts, format))));
    },
  };
}
export type TestRelay = Awaited<ReturnType<typeof testRelay>>;
