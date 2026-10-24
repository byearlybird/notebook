import { isRecord } from "./is-record";
import { Err, Ok, type Result } from "./result";
import {
  parseCiphertext,
  parseCount,
  parseDeviceID,
  parseEpoch,
  parseJobID,
  parseKeyID,
  parseMutationID,
  parseSeq,
  type Ciphertext,
  type DeviceID,
  type Epoch,
  type JobID,
  type KeyID,
  type MutationID,
  type ParseError,
  type Seq,
} from "./ids";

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
/**
 * One part of a segment: a client's encrypted fold of the log entries after
 * `start` up to `end`, which replaced them. A segment's parts hold disjoint
 * records in record order, so each applies on its own, in order, and applies
 * as well to a client whose position is inside the range. `mutationID`
 * is the caller's last mutation the segment covers, if it covers any.
 */
export type SegmentPart = {
  readonly kind: "segment";
  readonly start: Seq;
  readonly end: Seq;
  readonly epoch: Epoch;
  readonly format: number;
  readonly keyID: KeyID;
  readonly part: number;
  readonly parts: number;
  readonly payload: Ciphertext;
  readonly mutationID?: MutationID;
};
/** What a pull page holds: segments' parts, then log entries, the caller's own without payloads. */
export type PulledEntry = LogEntry | OwnLogEntry | SegmentPart;
/** How far a client has applied the segment that starts at its cursor: the segment's end, and how many of its parts. */
export type SegmentProgress = { end: Seq; applied: number };
/**
 * One page of the log after `from`, ending at `cursor`, both within the segment
 * named by `fromSegment` and `cursorSegment` when a client is partway through
 * one. `epoch` is the highest epoch in the log.
 */
export type PullResponse = {
  from: Seq;
  fromSegment?: SegmentProgress;
  cursor: Seq;
  cursorSegment?: SegmentProgress;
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

/** A position after `after`, such as the end of a range that starts there. */
function parseSeqAfter(value: unknown, after: number, label: string): Result<Seq, ParseError> {
  const seq = parseSeq(value, label);
  return seq.ok && seq.value <= after ? Err({ kind: "too-small", label, min: after + 1 }) : seq;
}

export type PushRequest = { deviceID: DeviceID; envelopes: MutationEnvelope[] };
export type PullRequest = {
  deviceID: DeviceID;
  after: Seq;
  segment?: SegmentProgress;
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

/**
 * Parses a pull from a client: a device ID, the position it has reached, an
 * optional page size, and how far it has applied the segment starting there.
 */
export function parsePull(
  deviceID: unknown,
  after: unknown,
  limit: unknown = 500,
  segment?: { end: unknown; applied: unknown },
): Result<PullRequest, ParseError> {
  const device = parseDeviceID(deviceID);
  if (!device.ok) return device;
  const from = parseSeq(after);
  if (!from.ok) return from;
  const pageSize = parseLimit(limit);
  if (!pageSize.ok) return pageSize;
  const request: PullRequest = { deviceID: device.value, after: from.value, limit: pageSize.value };
  if (segment) {
    const end = parseSeqAfter(segment.end, from.value, "segment end");
    if (!end.ok) return end;
    const applied = parseCount(segment.applied, "applied parts", 1);
    if (!applied.ok) return applied;
    request.segment = { end: end.value, applied: applied.value };
  }
  return Ok(request);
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

// Compaction: a client that holds the key folds a stretch of the log, or several
// segments, into one segment, which replaces them. The relay chooses what to
// compact from metadata alone, and accepts the result only if what it replaces is unchanged.

/** A stored segment, as a compaction job reads it. */
export type SegmentInfo = {
  start: Seq;
  end: Seq;
  epoch: Epoch;
  format: number;
  keyID: KeyID;
  parts: number;
};
/** What a compaction job folds: a stretch of log entries, or consecutive segments. */
export type CompactionInput =
  | { readonly kind: "log" }
  | { readonly kind: "segments"; readonly segments: SegmentInfo[] };
/**
 * What the relay asks one client to compact: the log entries after `start` up
 * to `end`, or the consecutive segments listed, into one segment with this
 * `epoch` and `keyID`. Its parts upload under `id`, and commit together.
 */
export type CompactionJob = {
  id: JobID;
  start: Seq;
  end: Seq;
  epoch: Epoch;
  keyID: KeyID;
  input: CompactionInput;
};
export type PlanRequest = { epoch: Epoch; keyID: KeyID };
export type ReadLogRequest = { after: Seq; end: Seq; limit: number };
export type ReadLogResult = { entries: LogEntry[]; hasMore: boolean };
export type ReadSegmentRequest = { start: Seq; end: Seq; part: number };
export type UploadRequest = { jobID: JobID; part: number; payload: Ciphertext };
export type CommitRequest = { jobID: JobID; parts: number; format: number };
/** `gone` when the job expired or another replaced it: its uploads are discarded. */
export type JobResult = { readonly kind: "ok" } | { readonly kind: "gone" };
/** One part of a segment, or `gone` when no such segment or part exists. */
export type ReadSegmentResult =
  | { readonly kind: "ok"; readonly payload: Ciphertext }
  | { readonly kind: "gone" };
/** A commit's outcome, or `incomplete` when parts below the count it names are missing. */
export type CommitResult = JobResult | { readonly kind: "incomplete" };

/** The most parts one segment can have. */
export const MAX_SEGMENT_PARTS = 100_000;

/** Parses a client's request for a compaction job: its schema epoch and the key it encrypts with. */
export function parsePlan(epoch: unknown, keyID: unknown): Result<PlanRequest, ParseError> {
  const parsedEpoch = parseEpoch(epoch);
  if (!parsedEpoch.ok) return parsedEpoch;
  const parsedKeyID = parseKeyID(keyID);
  if (!parsedKeyID.ok) return parsedKeyID;
  return Ok({ epoch: parsedEpoch.value, keyID: parsedKeyID.value });
}

/** Parses a read of the log entries after `after` up to `end`, with their payloads. */
export function parseReadLog(
  after: unknown,
  end: unknown,
  limit: unknown = 500,
): Result<ReadLogRequest, ParseError> {
  const from = parseSeq(after);
  if (!from.ok) return from;
  const to = parseSeqAfter(end, from.value - 1, "end");
  if (!to.ok) return to;
  const pageSize = parseLimit(limit);
  if (!pageSize.ok) return pageSize;
  return Ok({ after: from.value, end: to.value, limit: pageSize.value });
}

/** Parses a read of one part of the segment from `start` to `end`. */
export function parseReadSegment(
  start: unknown,
  end: unknown,
  part: unknown,
): Result<ReadSegmentRequest, ParseError> {
  const from = parseSeq(start, "segment start");
  if (!from.ok) return from;
  const to = parseSeqAfter(end, from.value, "segment end");
  if (!to.ok) return to;
  const index = parseCount(part, "part");
  if (!index.ok) return index;
  return Ok({ start: from.value, end: to.value, part: index.value });
}

const tooManyParts: ParseError = {
  kind: "too-large",
  label: "a segment",
  max: MAX_SEGMENT_PARTS,
  unit: "parts",
};

/** Parses one part of a compaction job's result. */
export function parseUpload(
  jobID: unknown,
  part: unknown,
  payload: unknown,
): Result<UploadRequest, ParseError> {
  const index = parseCount(part, "part");
  if (!index.ok) return index;
  if (index.value >= MAX_SEGMENT_PARTS) return Err(tooManyParts);
  const job = parseJobID(jobID);
  if (!job.ok) return job;
  const ciphertext = parseCiphertext(payload);
  if (!ciphertext.ok) return ciphertext;
  return Ok({ jobID: job.value, part: index.value, payload: ciphertext.value });
}

/** Parses a commit of a compaction job: how many parts it uploaded, and their format. */
export function parseCommit(
  jobID: unknown,
  parts: unknown,
  format: unknown,
): Result<CommitRequest, ParseError> {
  const count = parseCount(parts, "parts", 1);
  if (!count.ok) return count;
  if (count.value > MAX_SEGMENT_PARTS) return Err(tooManyParts);
  const job = parseJobID(jobID);
  if (!job.ok) return job;
  const parsedFormat = parseCount(format, "format", 1);
  if (!parsedFormat.ok) return parsedFormat;
  return Ok({ jobID: job.value, parts: count.value, format: parsedFormat.value });
}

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

/** Parses a log entry with its payload, as a pull or a compaction job's read returns it. */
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

/** Parses a stored segment's metadata, as a compaction job lists it. */
export function parseSegmentInfo(value: unknown): Result<SegmentInfo, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "segment" });
  const start = parseSeq(value.start, "segment start");
  if (!start.ok) return start;
  const end = parseSeqAfter(value.end, start.value, "segment end");
  if (!end.ok) return end;
  const epoch = parseEpoch(value.epoch);
  if (!epoch.ok) return epoch;
  const format = parseCount(value.format, "format", 1);
  if (!format.ok) return format;
  const keyID = parseKeyID(value.keyID);
  if (!keyID.ok) return keyID;
  const parts = parseCount(value.parts, "parts", 1);
  if (!parts.ok) return parts;
  if (parts.value > MAX_SEGMENT_PARTS) return Err(tooManyParts);
  return Ok({
    start: start.value,
    end: end.value,
    epoch: epoch.value,
    format: format.value,
    keyID: keyID.value,
    parts: parts.value,
  });
}

function parseSegmentPart(value: Record<string, unknown>): Result<SegmentPart, ParseError> {
  const info = parseSegmentInfo(value);
  if (!info.ok) return info;
  const part = parseCount(value.part, "part");
  if (!part.ok) return part;
  const payload = parseCiphertext(value.payload);
  if (!payload.ok) return payload;
  const segment: SegmentPart = {
    kind: "segment",
    ...info.value,
    part: part.value,
    payload: payload.value,
  };
  if (value.mutationID === undefined) return Ok(segment);
  const mutationID = parseMutationID(value.mutationID);
  return mutationID.ok ? Ok({ ...segment, mutationID: mutationID.value }) : mutationID;
}

function parsePulledEntry(value: unknown, own: DeviceID): Result<PulledEntry, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "pulled entry" });
  switch (value.kind) {
    case "entry":
      return parseLogEntry(value);
    case "own-entry":
      return parseOwnEntry(value, own);
    case "segment":
      return parseSegmentPart(value);
    default:
      return Err({ kind: "invalid", label: "pulled entry" });
  }
}

function parseProgress(value: unknown): Result<SegmentProgress, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "segment progress" });
  const end = parseSeq(value.end, "segment end");
  if (!end.ok) return end;
  const applied = parseCount(value.applied, "applied parts", 1);
  return applied.ok ? Ok({ end: end.value, applied: applied.value }) : applied;
}

const sameProgress = (left: SegmentProgress | undefined, right: SegmentProgress | undefined) =>
  left === right || (!!left && !!right && left.end === right.end && left.applied === right.applied);

/** Parses a page of the log, checking that it starts where `request` asked and that its own entries are the caller's. */
export function parsePullResponse(
  value: unknown,
  request: { deviceID: DeviceID; after: Seq; segment?: SegmentProgress },
): Result<PullResponse, ParseError> {
  const invalid: Result<never, ParseError> = Err({ kind: "invalid", label: "pull response" });
  if (
    !isRecord(value) ||
    value.from !== request.after ||
    typeof value.hasMore !== "boolean" ||
    !Array.isArray(value.entries)
  )
    return invalid;
  let fromSegment: SegmentProgress | undefined;
  if (value.fromSegment !== undefined) {
    const progress = parseProgress(value.fromSegment);
    if (!progress.ok) return progress;
    fromSegment = progress.value;
  }
  if (!sameProgress(fromSegment, request.segment)) return invalid;
  const cursor = parseSeq(value.cursor);
  if (!cursor.ok) return cursor;
  let cursorSegment: SegmentProgress | undefined;
  if (value.cursorSegment !== undefined) {
    const progress = parseProgress(value.cursorSegment);
    if (!progress.ok) return progress;
    cursorSegment = progress.value;
  }
  const epoch = parseEpoch(value.epoch);
  if (!epoch.ok) return epoch;
  const entries: PulledEntry[] = [];
  for (const item of value.entries as unknown[]) {
    const entry = parsePulledEntry(item, request.deviceID);
    if (!entry.ok) return entry;
    entries.push(entry.value);
  }
  return Ok({
    from: request.after,
    ...(fromSegment && { fromSegment }),
    cursor: cursor.value,
    ...(cursorSegment && { cursorSegment }),
    hasMore: value.hasMore,
    epoch: epoch.value,
    entries,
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

/** Parses the relay's answer to a compaction plan: a job, or null when there is nothing to do. */
export function parseCompactionPlan(value: unknown): Result<CompactionJob | null, ParseError> {
  const invalid: Result<never, ParseError> = Err({ kind: "invalid", label: "compaction job" });
  if (!isRecord(value) || !("job" in value))
    return Err({ kind: "invalid", label: "compaction plan" });
  const { job } = value;
  if (job === null) return Ok(null);
  if (!isRecord(job) || !isRecord(job.input)) return invalid;
  const id = parseJobID(job.id);
  if (!id.ok) return id;
  const start = parseSeq(job.start, "job start");
  if (!start.ok) return start;
  const end = parseSeqAfter(job.end, start.value, "job end");
  if (!end.ok) return end;
  const epoch = parseEpoch(job.epoch);
  if (!epoch.ok) return epoch;
  const keyID = parseKeyID(job.keyID);
  if (!keyID.ok) return keyID;
  const parsed = {
    id: id.value,
    start: start.value,
    end: end.value,
    epoch: epoch.value,
    keyID: keyID.value,
  };
  switch (job.input.kind) {
    case "log":
      return Ok({ ...parsed, input: { kind: "log" } });
    case "segments": {
      const listed = job.input.segments;
      if (!Array.isArray(listed) || !listed.length) return invalid;
      const segments: SegmentInfo[] = [];
      for (const item of listed as unknown[]) {
        const segment = parseSegmentInfo(item);
        if (!segment.ok) return segment;
        // Merged segments must tile the job's range, in order.
        if (segment.value.start !== (segments.at(-1)?.end ?? parsed.start)) return invalid;
        segments.push(segment.value);
      }
      if (segments.at(-1)!.end !== parsed.end) return invalid;
      return Ok({ ...parsed, input: { kind: "segments", segments } });
    }
    default:
      return invalid;
  }
}

/** Parses a message from a space's change feed. */
export function parseFeedMessage(value: unknown): Result<FeedMessage, ParseError> {
  if (!isRecord(value) || value.kind !== "head")
    return Err({ kind: "invalid", label: "change feed message" });
  const head = parseSeq(value.head, "head");
  return head.ok ? Ok({ kind: "head", head: head.value }) : head;
}
