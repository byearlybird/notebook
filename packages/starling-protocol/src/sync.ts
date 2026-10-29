import { Err, isRecord, Ok, parseArray, parseCount } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import {
  parseCiphertext,
  parseDeviceID,
  parseEpoch,
  parseKeyID,
  parseMutationID,
  parseSeq,
} from "./ids";
import type { Ciphertext, DeviceID, Epoch, KeyID, MutationID, Seq } from "./ids";

export { MAX_PAYLOAD_BYTES } from "./ids";

// What crosses from clients to a relay: parsing at the Worker's boundary, and
// the requests and results the relay's RPC methods take and return. It uses
// no Workers APIs, so code outside workerd, such as tests in Node, can share it.

/**
 * What a client sends: one local transaction, encrypted end to end. The server
 * may read only these envelope fields; the payload is ciphertext to it.
 * `format` names the payload encoding and `keyID` the key that encrypts it;
 * there is no plaintext. `epoch` is the sender's schema compatibility epoch; it
 * stays outside the payload so the relay can refuse writes from clients that need to update.
 */
export type MutationEnvelope = {
  mutationID: MutationID;
  epoch: Epoch;
  format: number;
  keyID: KeyID;
  payload: Ciphertext;
};
/** A mutation once the server has ordered it. */
export type LogEntry = MutationEnvelope & { readonly kind: "entry"; seq: Seq; deviceID: DeviceID };
/** The caller's own entries come back without their payload; the client still has them in its outbox. */
export type OwnLogEntry = {
  readonly kind: "own-entry";
  readonly seq: Seq;
  readonly deviceID: DeviceID;
  readonly mutationID: MutationID;
};
/** What a pull page holds: log entries, the caller's own without payloads. */
export type PulledEntry = LogEntry | OwnLogEntry;
/** One page of the log after `from`, ending at `cursor`. `epoch` is the highest epoch in the log. */
export type PullResponse = {
  from: Seq;
  cursor: Seq;
  hasMore: boolean;
  epoch: Epoch;
  entries: PulledEntry[];
};

const MAX_PAGE = 1000;

function parseEnvelope(value: unknown): Result<MutationEnvelope, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "envelope" });
  // Every payload is encrypted, so one without a key is plaintext and refused.
  const keyID = parseKeyID(value.keyID);
  if (!keyID.ok) return Err({ kind: "unencrypted" });
  const mutationID = parseMutationID(value.mutationID);
  if (!mutationID.ok) return mutationID;
  const epoch = parseEpoch(value.epoch);
  if (!epoch.ok) return epoch;
  const format = parseCount(value.format, "format", 1);
  if (!format.ok) return format;
  const payload = parseCiphertext(value.payload);
  if (!payload.ok) return payload;
  return Ok({
    mutationID: mutationID.value,
    epoch: epoch.value,
    format: format.value,
    keyID: keyID.value,
    payload: payload.value,
  });
}

/** A page size: at least one, and at most the relay's page. */
function parseLimit(value: unknown): Result<number, ParseError> {
  const limit = parseCount(value, "limit", 1);
  return limit.ok ? Ok(Math.min(limit.value, MAX_PAGE)) : limit;
}

export type PushRequest = { deviceID: DeviceID; envelopes: MutationEnvelope[] };
export type PullRequest = {
  deviceID: DeviceID;
  after: Seq;
  limit: number;
};

/** Parses a push from a client: a device ID and its envelopes, with increasing mutation IDs. */
export function parsePush(deviceID: unknown, mutations: unknown): Result<PushRequest, ParseError> {
  const device = parseDeviceID(deviceID);
  if (!device.ok) return device;
  if (!Array.isArray(mutations)) return Err({ kind: "invalid", label: "mutations array" });
  const envelopes: MutationEnvelope[] = [];
  for (const mutation of mutations) {
    const envelope = parseEnvelope(mutation);
    if (!envelope.ok) return envelope;
    if (envelopes.length && envelope.value.mutationID <= envelopes.at(-1)!.mutationID)
      return Err({ kind: "out-of-order", label: "mutation IDs" });
    envelopes.push(envelope.value);
  }
  return Ok({ deviceID: device.value, envelopes });
}

/** Parses a pull from a client: a device ID, the position it has reached, and an optional page size. */
export function parsePull(
  deviceID: unknown,
  after: unknown,
  limit: unknown = 500,
): Result<PullRequest, ParseError> {
  const device = parseDeviceID(deviceID);
  if (!device.ok) return device;
  const from = parseSeq(after);
  if (!from.ok) return from;
  const pageSize = parseLimit(limit);
  if (!pageSize.ok) return pageSize;
  return Ok({ deviceID: device.value, after: from.value, limit: pageSize.value });
}

export type PushResult = {
  lastMutationID: MutationID | 0;
  head: Seq;
  appended: number;
  epoch: Epoch;
};
/** A page of the log, or a refusal when the client claims a position the log has not reached. */
export type PullResult =
  | { readonly kind: "page"; readonly page: PullResponse }
  | { readonly kind: "cursor-ahead"; readonly head: Seq };
/** What a space's change feed sends: the log's new head after a push. */
export type FeedMessage = { readonly kind: "head"; readonly head: Seq };

// The relay's answers, parsed on arrival at the client. Each is checked for
// shape here; the client checks that it fits what it asked for.

function parseLogEntry(value: Record<string, unknown>): Result<LogEntry, ParseError> {
  const envelope = parseEnvelope(value);
  if (!envelope.ok) return envelope;
  const seq = parseSeq(value.seq, "sequence number");
  if (!seq.ok) return seq;
  const deviceID = parseDeviceID(value.deviceID);
  if (!deviceID.ok) return deviceID;
  return Ok({ kind: "entry", ...envelope.value, seq: seq.value, deviceID: deviceID.value });
}

/** Parses a log entry with its payload, as a pull returns it. */
export function parseEntry(value: unknown): Result<LogEntry, ParseError> {
  return isRecord(value) && value.kind === "entry"
    ? parseLogEntry(value)
    : Err({ kind: "invalid", label: "log entry" });
}

function parseOwnEntry(
  value: Record<string, unknown>,
  own: DeviceID,
): Result<OwnLogEntry, ParseError> {
  const seq = parseSeq(value.seq, "sequence number");
  if (!seq.ok) return seq;
  const mutationID = parseMutationID(value.mutationID);
  if (!mutationID.ok) return mutationID;
  // Only the caller's own entries come without payloads.
  if (value.deviceID !== own) return Err({ kind: "invalid", label: "own log entry" });
  return Ok({ kind: "own-entry", seq: seq.value, deviceID: own, mutationID: mutationID.value });
}

function parsePulledEntry(value: unknown, own: DeviceID): Result<PulledEntry, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "pulled entry" });
  switch (value.kind) {
    case "entry":
      return parseLogEntry(value);
    case "own-entry":
      return parseOwnEntry(value, own);
    default:
      return Err({ kind: "invalid", label: "pulled entry" });
  }
}

/** Parses a page of the log, checking that it starts where `request` asked and that its own entries are the caller's. */
export function parsePullResponse(
  value: unknown,
  request: { deviceID: DeviceID; after: Seq },
): Result<PullResponse, ParseError> {
  const invalid: Result<never, ParseError> = Err({ kind: "invalid", label: "pull response" });
  if (!isRecord(value) || value.from !== request.after || typeof value.hasMore !== "boolean")
    return invalid;
  const cursor = parseSeq(value.cursor);
  if (!cursor.ok) return cursor;
  const epoch = parseEpoch(value.epoch);
  if (!epoch.ok) return epoch;
  const entries = parseArray(
    value.entries,
    (item) => parsePulledEntry(item, request.deviceID),
    "pull response",
  );
  if (!entries.ok) return entries;
  return Ok({
    from: request.after,
    cursor: cursor.value,
    hasMore: value.hasMore,
    epoch: epoch.value,
    entries: entries.value,
  });
}

/** What the relay answers a push with: the device's last mutation it holds, and the log's epoch. */
export type PushResponse = { lastMutationID: MutationID | 0; epoch: Epoch };

/** Parses the relay's answer to a push. */
export function parsePushResponse(value: unknown): Result<PushResponse, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "push response" });
  const epoch = parseEpoch(value.epoch);
  if (!epoch.ok) return epoch;
  if (value.lastMutationID === 0) return Ok({ lastMutationID: 0, epoch: epoch.value });
  const lastMutationID = parseMutationID(value.lastMutationID);
  return lastMutationID.ok
    ? Ok({ lastMutationID: lastMutationID.value, epoch: epoch.value })
    : lastMutationID;
}

/** Parses a message from a space's change feed. */
export function parseFeedMessage(value: unknown): Result<FeedMessage, ParseError> {
  if (!isRecord(value) || value.kind !== "head")
    return Err({ kind: "invalid", label: "change feed message" });
  const head = parseSeq(value.head, "head");
  return head.ok ? Ok({ kind: "head", head: head.value }) : head;
}
