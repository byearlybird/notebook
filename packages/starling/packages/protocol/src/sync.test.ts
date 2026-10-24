import { expect, test } from "vite-plus/test";
import {
  parseCompactionPlan,
  parseEntry,
  parseFeedMessage,
  parsePullResponse,
  parsePushResponse,
} from "./sync";
import { deviceID, seq } from "./test-utils";

const own = deviceID("own");
const envelope = { mutationID: 1, epoch: 1, format: 1, keyID: "key-1", payload: "opaque" };
const page = (fields: object = {}) => ({
  from: 0,
  cursor: 2,
  hasMore: false,
  epoch: 1,
  entries: [],
  ...fields,
});

test("a pull page parses when it starts where the client asked, with entries of known kinds", () => {
  const entries = [
    {
      kind: "segment",
      start: 0,
      end: 1,
      epoch: 1,
      format: 1,
      keyID: "key-1",
      part: 0,
      parts: 1,
      payload: "folded",
      mutationID: 3,
    },
    { kind: "own-entry", seq: 2, deviceID: "own", mutationID: 4 },
  ];
  expect(parsePullResponse(page({ entries }), { deviceID: own, after: seq(0) })).toEqual({
    ok: true,
    value: page({ entries }),
  });
  for (const bad of [
    page({ from: 1 }),
    page({ cursor: -1 }),
    page({ epoch: 0 }),
    page({ entries: {} }),
    page({ fromSegment: { end: 4, applied: 1 } }),
    page({ entries: [{ seq: 1, deviceID: "other", ...envelope }] }),
    page({ entries: [{ kind: "entry", seq: 1, deviceID: "other", ...envelope, payload: 5 }] }),
    // Only the caller's own entries come without payloads.
    page({ entries: [{ kind: "own-entry", seq: 1, deviceID: "other", mutationID: 1 }] }),
  ])
    expect(parsePullResponse(bad, { deviceID: own, after: seq(0) })).toMatchObject({ ok: false });
});

test("log entries, push answers and feed messages parse", () => {
  expect(parseEntry({ kind: "entry", seq: 1, deviceID: "other", ...envelope })).toMatchObject({
    ok: true,
    value: { kind: "entry", seq: 1 },
  });
  expect(
    parseEntry({ kind: "entry", seq: 1, deviceID: "other", ...envelope, keyID: null }),
  ).toEqual({ ok: false, error: { kind: "unencrypted" } });
  expect(parsePushResponse({ lastMutationID: 0, epoch: 2 })).toEqual({
    ok: true,
    value: { lastMutationID: 0, epoch: 2 },
  });
  expect(parsePushResponse({ lastMutationID: 0, epoch: 0 })).toMatchObject({ ok: false });
  expect(parseFeedMessage({ kind: "head", head: 3 })).toEqual({
    ok: true,
    value: { kind: "head", head: 3 },
  });
  expect(parseFeedMessage({ type: "head", head: 3 })).toMatchObject({ ok: false });
});

test("a compaction plan's merged segments must tile its range", () => {
  const segment = (start: number, end: number) => ({
    start,
    end,
    epoch: 1,
    format: 1,
    keyID: "key-1",
    parts: 1,
  });
  const job = (segments: object[]) => ({
    job: {
      id: "job-1",
      start: 0,
      end: 8,
      epoch: 1,
      keyID: "key-1",
      input: { kind: "segments", segments },
    },
  });
  expect(parseCompactionPlan({ job: null })).toEqual({ ok: true, value: null });
  expect(parseCompactionPlan(job([segment(0, 4), segment(4, 8)]))).toMatchObject({
    ok: true,
    value: { input: { kind: "segments" } },
  });
  for (const segments of [
    [],
    [segment(0, 4)],
    [segment(0, 4), segment(5, 8)],
    [segment(4, 8), segment(0, 4)],
  ]) {
    expect(parseCompactionPlan(job(segments))).toMatchObject({ ok: false });
  }
  expect(parseCompactionPlan({})).toMatchObject({ ok: false });
});
