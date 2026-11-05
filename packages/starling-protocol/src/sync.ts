import { Err, isRecord, Ok, parseArray, parseCount } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import {
  MAX_PAYLOAD_BYTES,
  parseCiphertext,
  parseDeviceID,
  parseEpoch,
  parseKeyID,
  parseLabel,
  parseMutationID,
  parseVersion,
} from "./ids";
import type { Ciphertext, DeviceID, Epoch, KeyID, Label, MutationID, Version } from "./ids";

// What crosses between clients and a relay that keeps one encrypted value per record
// (docs/decisions/record-store.md): parsing at the Worker's boundary, the requests and results of
// the relay's RPC methods, and parsing the relay's answers at the client. It uses no Workers APIs,
// so code outside workerd, such as tests in Node, can share it.

/**
 * One record a push names. A write carries the record's whole new value, encrypted, which the
 * relay may store but not read: `format` names its encoding and `keyID` the key that encrypts it,
 * and there is no plaintext. A check carries no value, for a record the push leaves as it was.
 * Either applies only while the record is still at `base`, 0 for one the relay has never held.
 */
export type PushedRecord =
  | {
      readonly kind: "write";
      readonly label: Label;
      readonly base: Version;
      readonly format: number;
      readonly keyID: KeyID;
      readonly payload: Ciphertext;
    }
  | { readonly kind: "check"; readonly label: Label; readonly base: Version };

/**
 * A push: records that apply together or not at all. `mutationID` is the last of the device's
 * transactions they carry, and `epoch` is the sender's schema compatibility epoch, outside the
 * payloads so the relay can refuse writes from clients that need to update.
 */
export type PushRequest = {
  deviceID: DeviceID;
  mutationID: MutationID;
  epoch: Epoch;
  records: PushedRecord[];
};

/**
 * What a push did. `applied`: the relay holds its transactions, now or from an earlier try, and
 * `head` is the space's latest version. `stale`: a record moved past its base, so nothing was
 * written; the client pulls and pushes again. `outdated`: the space holds writes from the newer
 * `epoch`, so nothing was written and the client must update.
 */
export type PushResult =
  | { readonly kind: "applied"; readonly head: Version }
  | { readonly kind: "stale" }
  | { readonly kind: "outdated"; readonly epoch: Epoch };

/** A record as the relay holds it: its value as the write at `version` left it, and who wrote it. */
export type StoredRecord = {
  label: Label;
  version: Version;
  deviceID: DeviceID;
  mutationID: MutationID;
  epoch: Epoch;
  format: number;
  keyID: KeyID;
  payload: Ciphertext;
};

/**
 * A page of the records written after `from`, in version order, ending at `cursor`. `epoch` is
 * the space's, the latest write's. `acknowledged` is the asking device's last mutation ID the
 * relay holds, read with the page.
 */
export type PullPage = {
  from: Version;
  cursor: Version;
  hasMore: boolean;
  epoch: Epoch;
  acknowledged: MutationID | 0;
  records: StoredRecord[];
};

export type PullRequest = { deviceID: DeviceID; after: Version; limit: number };
/** What a space's change feed sends: the new head after a push that wrote. */
export type FeedMessage = { readonly kind: "head"; readonly head: Version };
/** A page, or a refusal when the client claims a version the space has not reached. */
export type PullResult =
  | { readonly kind: "page"; readonly page: PullPage }
  | { readonly kind: "cursor-ahead"; readonly head: Version };

/**
 * The most payload one push carries, in UTF-8 bytes: sixteen records of the largest size. A push
 * reaches the space's object over RPC, which workerd caps at 32 MiB.
 */
export const MAX_PUSH_BYTES = 16 * MAX_PAYLOAD_BYTES;
const MAX_PAGE = 1000;
const utf8 = new TextEncoder();

function parsePushedRecord(value: unknown): Result<PushedRecord, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "pushed record" });
  const label = parseLabel(value.label);
  if (!label.ok) return label;
  const base = parseVersion(value.base, "base version");
  if (!base.ok) return base;
  if (value.kind === "check") return Ok({ kind: "check", label: label.value, base: base.value });
  if (value.kind !== "write") return Err({ kind: "invalid", label: "pushed record" });
  // Every value is encrypted, so one without a key is plaintext and refused.
  const keyID = parseKeyID(value.keyID);
  if (!keyID.ok) return Err({ kind: "unencrypted" });
  const format = parseCount(value.format, "format", 1);
  if (!format.ok) return format;
  const payload = parseCiphertext(value.payload);
  if (!payload.ok) return payload;
  return Ok({
    kind: "write",
    label: label.value,
    base: base.value,
    format: format.value,
    keyID: keyID.value,
    payload: payload.value,
  });
}

/** Parses a push from a client: at least one record, each named once, within the push's size. */
export function parsePush(body: Record<string, unknown>): Result<PushRequest, ParseError> {
  const deviceID = parseDeviceID(body.deviceID);
  if (!deviceID.ok) return deviceID;
  const mutationID = parseMutationID(body.mutationID);
  if (!mutationID.ok) return mutationID;
  const epoch = parseEpoch(body.epoch);
  if (!epoch.ok) return epoch;
  const records = parseArray(body.records, parsePushedRecord, "pushed records");
  if (!records.ok) return records;
  if (!records.value.length) return Err({ kind: "invalid", label: "pushed records" });
  const labels = new Set(records.value.map((record) => record.label));
  if (labels.size !== records.value.length)
    return Err({ kind: "invalid", label: "pushed records, which name a record twice" });
  let bytes = 0;
  for (const record of records.value)
    if (record.kind === "write") bytes += utf8.encode(record.payload).byteLength;
  if (bytes > MAX_PUSH_BYTES)
    return Err({ kind: "too-large", label: "a push", max: MAX_PUSH_BYTES, unit: "bytes" });
  return Ok({
    deviceID: deviceID.value,
    mutationID: mutationID.value,
    epoch: epoch.value,
    records: records.value,
  });
}

/** Parses a pull from a client: a device ID, the version it has reached, and an optional page size. */
export function parsePull(
  deviceID: unknown,
  after: unknown,
  limit: unknown = 500,
): Result<PullRequest, ParseError> {
  const device = parseDeviceID(deviceID);
  if (!device.ok) return device;
  const from = parseVersion(after, "cursor");
  if (!from.ok) return from;
  const pageSize = parseCount(limit, "limit", 1);
  if (!pageSize.ok) return pageSize;
  return Ok({
    deviceID: device.value,
    after: from.value,
    limit: Math.min(pageSize.value, MAX_PAGE),
  });
}

// The relay's answers, parsed on arrival at the client. Each is checked for shape here; the client
// checks that it fits what it asked for.

/** Parses the relay's answer to a push. */
export function parsePushResult(value: unknown): Result<PushResult, ParseError> {
  const invalid: Result<never, ParseError> = Err({ kind: "invalid", label: "push response" });
  if (!isRecord(value)) return invalid;
  switch (value.kind) {
    case "applied": {
      const head = parseVersion(value.head, "head");
      return head.ok ? Ok({ kind: "applied", head: head.value }) : head;
    }
    case "stale":
      return Ok({ kind: "stale" });
    case "outdated": {
      const epoch = parseEpoch(value.epoch);
      return epoch.ok ? Ok({ kind: "outdated", epoch: epoch.value }) : epoch;
    }
    default:
      return invalid;
  }
}

function parseStoredRecord(value: unknown): Result<StoredRecord, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "pulled record" });
  const label = parseLabel(value.label);
  if (!label.ok) return label;
  const version = parseVersion(value.version);
  if (!version.ok) return version;
  const deviceID = parseDeviceID(value.deviceID);
  if (!deviceID.ok) return deviceID;
  const mutationID = parseMutationID(value.mutationID);
  if (!mutationID.ok) return mutationID;
  const epoch = parseEpoch(value.epoch);
  if (!epoch.ok) return epoch;
  const keyID = parseKeyID(value.keyID);
  if (!keyID.ok) return Err({ kind: "unencrypted" });
  const format = parseCount(value.format, "format", 1);
  if (!format.ok) return format;
  const payload = parseCiphertext(value.payload);
  if (!payload.ok) return payload;
  return Ok({
    label: label.value,
    version: version.value,
    deviceID: deviceID.value,
    mutationID: mutationID.value,
    epoch: epoch.value,
    format: format.value,
    keyID: keyID.value,
    payload: payload.value,
  });
}

/**
 * Parses a page, checking that it starts where `after` asked, that its records come in increasing
 * versions after it, and that it ends at the last of them.
 */
export function parsePullPage(
  value: unknown,
  request: { after: Version },
): Result<PullPage, ParseError> {
  const invalid: Result<never, ParseError> = Err({ kind: "invalid", label: "pull response" });
  if (!isRecord(value) || value.from !== request.after || typeof value.hasMore !== "boolean")
    return invalid;
  const cursor = parseVersion(value.cursor, "cursor");
  if (!cursor.ok) return cursor;
  const epoch = parseEpoch(value.epoch);
  if (!epoch.ok) return epoch;
  const acknowledged =
    value.acknowledged === 0 ? Ok(0 as const) : parseMutationID(value.acknowledged);
  if (!acknowledged.ok) return acknowledged;
  const records = parseArray(value.records, parseStoredRecord, "pulled records");
  if (!records.ok) return records;
  let last = request.after;
  for (const record of records.value) {
    if (record.version <= last) return Err({ kind: "out-of-order", label: "pulled versions" });
    last = record.version;
  }
  if (cursor.value !== last) return invalid;
  return Ok({
    from: request.after,
    cursor: cursor.value,
    hasMore: value.hasMore,
    epoch: epoch.value,
    acknowledged: acknowledged.value,
    records: records.value,
  });
}

/** Parses a message from a space's change feed. */
export function parseFeedMessage(value: unknown): Result<FeedMessage, ParseError> {
  if (!isRecord(value) || value.kind !== "head")
    return Err({ kind: "invalid", label: "change feed message" });
  const head = parseVersion(value.head, "head");
  return head.ok ? Ok({ kind: "head", head: head.value }) : head;
}
