import { expect, test } from "vite-plus/test";
import { parseEntry, parseFeedMessage, parsePullResponse, parsePushResponse } from "./sync";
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
    { kind: "entry", seq: 1, deviceID: "other", ...envelope },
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
