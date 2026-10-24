import type { Mutation, MutationGroup } from "./state";
import { absurd, isRecord, orThrow } from "@studio/utils";
import { parseMutationPayload, parseJSON, parseSegmentPartPayload } from "./sync";
import type { MutationPayload } from "./sync";
import {
  decryptPayload,
  decryptSegmentPart,
  encryptSegmentPart,
  ENCRYPTED_FORMAT,
  maxPlaintextBytes,
  UnknownKeyError,
} from "./encryption";
import type { AccountKey } from "./encryption";
import {
  MAX_PAYLOAD_BYTES,
  MAX_SEGMENT_PARTS,
  parseCompactionPlan,
  parseEntry,
} from "@byearlybird/starling-protocol/sync";
import type { CompactionJob, LogEntry, SegmentInfo } from "@byearlybird/starling-protocol/sync";
import { nextSeq, parseCiphertext } from "@byearlybird/starling-protocol/ids";
import type {
  Ciphertext,
  Epoch,
  JobID,
  KeyID,
  Seq,
  SpaceID,
} from "@byearlybird/starling-protocol/ids";

// Compaction, the client's side (docs/decisions/compaction.md). The relay cannot read
// payloads, so a client holding the key folds a stretch of the log, or several
// segments, into one segment: per record, the fewest mutations with the same
// effect on any earlier state. Segments hold records in order, split into parts
// that each fit a payload, so merging segments streams through them one part at
// a time, and no job ever needs the client's own data.

type Update = Extract<Mutation, { kind: "update" }>;
type Create = Extract<Mutation, { kind: "create" }>;

/** The most mutation JSON one part holds, so its encrypted payload fits the relay's limit, like a transaction's. */
export const MAX_PART_BYTES = maxPlaintextBytes(MAX_PAYLOAD_BYTES);
const utf8 = new TextEncoder();
const PAGE = 500;

/** One update with the effect of `first` then `second`. Updates replace whole fields, so the later one wins each field. */
function composeUpdates(first: Update, second: Update): Update {
  const value = { ...first.value };
  for (const field of second.unset ?? []) delete value[field];
  const unset = new Set(first.unset);
  for (const field of Object.keys(second.value)) unset.delete(field);
  for (const field of second.unset ?? []) unset.add(field);
  const composed: Update = {
    kind: "update",
    collection: second.collection,
    entityID: second.entityID,
    value: { ...value, ...second.value },
  };
  return unset.size ? { ...composed, unset: [...unset] } : composed;
}

/**
 * Folds one record's mutations, in log order, into at most three with the same
 * effect on the record whatever its state before them: a deletion alone, since
 * deletion is permanent; or the updates before the first creation, which apply
 * only to a record that already existed, then that creation, which applies only
 * to an unknown record, then the updates after it. Later creations never apply.
 * `fromStart` means nothing precedes them, so the record starts unknown: updates
 * before a creation are dropped, and a record never created leaves nothing.
 */
export function foldRecord(mutations: readonly Mutation[], fromStart: boolean): Mutation[] {
  const deletion = mutations.find((mutation) => mutation.kind === "delete");
  if (deletion) return [deletion];
  let before: Update | undefined;
  let creation: Create | undefined;
  let after: Update | undefined;
  for (const mutation of mutations) {
    switch (mutation.kind) {
      case "create":
        creation ??= mutation;
        break;
      case "update":
        if (creation) after = after ? composeUpdates(after, mutation) : mutation;
        else before = before ? composeUpdates(before, mutation) : mutation;
        break;
      case "delete":
        break;
      default:
        return absurd(mutation);
    }
  }
  return [
    ...(!fromStart && before ? [before] : []),
    ...(creation ? [creation] : []),
    ...(after ? [after] : []),
  ];
}

const mutationBytes = (mutation: Mutation) => utf8.encode(JSON.stringify(mutation)).byteLength;
// The bytes `{"mutations":[]}` adds around a part's mutations.
const PART_OVERHEAD = utf8.encode(
  JSON.stringify({ mutations: [] } satisfies MutationPayload),
).byteLength;

/**
 * Splits an update too large for one part into updates of disjoint fields,
 * which have the same effect in any order. A creation always fits, since it
 * arrived in a transaction, and so does any one field.
 */
export function splitUpdate(update: Update, maxBytes = MAX_PART_BYTES): Update[] {
  if (mutationBytes(update) + PART_OVERHEAD <= maxBytes) return [update];
  const { collection, entityID } = update;
  const pieces: Update[] = [];
  let piece: Update = { kind: "update", collection, entityID, value: {} };
  const fits = (candidate: Update) => mutationBytes(candidate) + PART_OVERHEAD <= maxBytes;
  const add = (grow: (piece: Update) => Update) => {
    const grown = grow(piece);
    if (fits(grown) || (!Object.keys(piece.value).length && !piece.unset)) {
      piece = grown;
      return;
    }
    pieces.push(piece);
    piece = grow({ kind: "update", collection, entityID, value: {} });
  };
  for (const [field, value] of Object.entries(update.value))
    add((current) => ({ ...current, value: { ...current.value, [field]: value } }));
  for (const field of update.unset ?? [])
    add((current) => ({ ...current, unset: [...(current.unset ?? []), field] }));
  pieces.push(piece);
  return pieces;
}

/** Orders records by collection, then ID, comparing UTF-16 code units, as segments store them. */
function compareRecords(left: Mutation, right: Mutation): number {
  if (left.collection !== right.collection) return left.collection < right.collection ? -1 : 1;
  if (left.entityID !== right.entityID) return left.entityID < right.entityID ? -1 : 1;
  return 0;
}

/** Groups mutations, in log order, by record, sorted as segments store them. */
function groupRecords(mutations: Iterable<Mutation>): MutationGroup[] {
  const groups = new Map<string, MutationGroup>();
  for (const mutation of mutations) {
    const key = JSON.stringify([mutation.collection, mutation.entityID]);
    const group = groups.get(key);
    if (group) group.push(mutation);
    else groups.set(key, [mutation]);
  }
  return [...groups.values()].sort((left, right) => compareRecords(left[0], right[0]));
}

/** Packs mutations, in order, into parts of at most `maxBytes` of JSON. */
export async function* packParts(
  mutations: AsyncIterable<Mutation> | Iterable<Mutation>,
  maxBytes = MAX_PART_BYTES,
): AsyncGenerator<Mutation[]> {
  let part: Mutation[] = [];
  let bytes = PART_OVERHEAD;
  for await (const mutation of mutations) {
    for (const piece of mutation.kind === "update" ? splitUpdate(mutation, maxBytes) : [mutation]) {
      // A comma separates each mutation after the first.
      const size = mutationBytes(piece) + (part.length ? 1 : 0);
      if (part.length && bytes + size > maxBytes) {
        yield part;
        part = [];
        bytes = PART_OVERHEAD;
      }
      bytes += mutationBytes(piece) + (part.length ? 1 : 0);
      part.push(piece);
    }
  }
  if (part.length) yield part;
}

/** Calls the relay makes for compaction. Results are untrusted: the job checks them. */
export interface CompactionTransport {
  plan(
    request: { spaceID: SpaceID; epoch: Epoch; keyID: KeyID },
    signal: AbortSignal,
  ): Promise<unknown>;
  readLog(
    request: { spaceID: SpaceID; after: Seq; end: Seq; limit: number },
    signal: AbortSignal,
  ): Promise<unknown>;
  readSegment(
    request: { spaceID: SpaceID; start: Seq; end: Seq; part: number },
    signal: AbortSignal,
  ): Promise<unknown>;
  upload(
    request: { spaceID: SpaceID; jobID: JobID; part: number; payload: Ciphertext },
    signal: AbortSignal,
  ): Promise<unknown>;
  commit(
    request: { spaceID: SpaceID; jobID: JobID; parts: number; format: number },
    signal: AbortSignal,
  ): Promise<unknown>;
}

export type CompactionOptions = {
  spaceID: SpaceID;
  epoch: Epoch;
  accountKey: AccountKey;
  transport: CompactionTransport;
  signal: AbortSignal;
};

/**
 * Asks the relay what to compact, and compacts it. Resolves true once a job
 * commits, false when there is nothing to do; rejects when the job fails, such
 * as when another replaced it, which changes nothing.
 */
export async function compactOnce(options: CompactionOptions): Promise<boolean> {
  const { spaceID, epoch, accountKey, transport, signal } = options;
  const job = orThrow(
    parseCompactionPlan(await transport.plan({ spaceID, epoch, keyID: accountKey.keyID }, signal)),
    "Invalid compaction plan",
  );
  if (!job) return false;
  if (job.keyID !== accountKey.keyID) throw new UnknownKeyError(job.keyID);
  if (job.epoch > epoch)
    throw new RangeError(
      `A compaction job for epoch ${job.epoch} reached a client on epoch ${epoch}`,
    );
  const fromStart = job.start === 0;
  const records =
    job.input.kind === "log"
      ? foldLog(await readLog(job, options), options, fromStart)
      : mergeSegments(job.input.segments, options, fromStart);
  let parts = 0;
  // One part waits for the next, so the last is known when it is encrypted.
  let waiting: Mutation[] | undefined;
  const upload = async (mutations: Mutation[], last: boolean) => {
    if (parts >= MAX_SEGMENT_PARTS) throw new RangeError("This segment would have too many parts");
    const { payload } = await encryptSegmentPart(
      accountKey,
      JSON.stringify({ mutations } satisfies MutationPayload),
      { spaceID, start: job.start, end: job.end, epoch: job.epoch, part: parts, last },
    );
    await transport.upload({ spaceID, jobID: job.id, part: parts++, payload }, signal);
  };
  for await (const part of packParts(records)) {
    if (waiting) await upload(waiting, false);
    waiting = part;
  }
  // A segment that leaves nothing still needs one part, so it replaces its range.
  await upload(waiting ?? [], true);
  await transport.commit({ spaceID, jobID: job.id, parts, format: ENCRYPTED_FORMAT }, signal);
  return true;
}

/** Reads a job's entries in order, every one of them, so nothing between `start` and `end` is missed. */
async function readLog(
  job: CompactionJob,
  { spaceID, transport, signal }: CompactionOptions,
): Promise<LogEntry[]> {
  const entries: LogEntry[] = [];
  let after = job.start;
  while (after < job.end) {
    const body = await transport.readLog({ spaceID, after, end: job.end, limit: PAGE }, signal);
    if (!isRecord(body) || !Array.isArray(body.entries) || !body.entries.length)
      throw new TypeError("Invalid compaction log page");
    for (const item of body.entries as unknown[]) {
      const entry = orThrow(parseEntry(item), "Invalid compaction log page");
      if (entry.seq !== nextSeq(after) || entry.epoch > job.epoch)
        throw new TypeError("Invalid compaction log page");
      entries.push(entry);
      after = entry.seq;
    }
  }
  return entries;
}

/**
 * Decrypts and folds a job's entries. Like every client applying them, it
 * skips a transaction whole when any of it is invalid or fails authentication,
 * and stops at an unknown format or key rather than skip what it cannot read.
 */
async function* foldLog(
  entries: LogEntry[],
  { spaceID, accountKey }: CompactionOptions,
  fromStart: boolean,
): AsyncGenerator<Mutation> {
  const transactions = await Promise.all(
    entries.map(async ({ deviceID, mutationID, epoch, ...envelope }) =>
      parseMutationPayload(
        parseJSON(
          await decryptPayload(accountKey, envelope, { spaceID, deviceID, mutationID, epoch }),
        ),
      ),
    ),
  );
  for (const group of groupRecords(
    transactions.flatMap((mutations) => (mutations.ok ? mutations.value : [])),
  ))
    yield* foldRecord(group, fromStart);
}

/** Merges consecutive segments record by record, reading one part of each at a time. */
async function* mergeSegments(
  segments: SegmentInfo[],
  options: CompactionOptions,
  fromStart: boolean,
): AsyncGenerator<Mutation> {
  const inputs = segments.map((segment) => recordsOf(segmentMutations(segment, options)));
  const heads = await Promise.all(inputs.map((input) => input.next()));
  for (;;) {
    let first: MutationGroup | undefined;
    for (const head of heads)
      if (!head.done && (!first || compareRecords(head.value[0], first[0]) < 0)) first = head.value;
    if (!first) return;
    const mutations: Mutation[] = [];
    // Earlier segments come first, so the record's mutations stay in log order.
    for (const [i, head] of heads.entries()) {
      if (head.done || compareRecords(head.value[0], first[0]) !== 0) continue;
      mutations.push(...head.value);
      heads[i] = await inputs[i]!.next();
    }
    yield* foldRecord(mutations, fromStart);
  }
}

/** A segment's mutations in order. A part that fails authentication or is invalid is skipped, as clients applying it skip it. */
async function* segmentMutations(
  segment: SegmentInfo,
  { spaceID, accountKey, transport, signal }: CompactionOptions,
): AsyncGenerator<Mutation> {
  const { start, end, epoch, format, keyID, parts } = segment;
  for (let part = 0; part < parts; part++) {
    const body = await transport.readSegment({ spaceID, start, end, part }, signal);
    const payload = orThrow(
      parseCiphertext(isRecord(body) ? body.payload : undefined),
      "Invalid segment part",
    );
    const text = await decryptSegmentPart(
      accountKey,
      { format, keyID, payload },
      { spaceID, start, end, epoch, part, last: part === parts - 1 },
    );
    const mutations = parseSegmentPartPayload(parseJSON(text));
    if (mutations.ok) yield* mutations.value;
  }
}

/** Groups a segment's mutations by record, checking that records arrive in order, each once. */
async function* recordsOf(mutations: AsyncIterable<Mutation>): AsyncGenerator<MutationGroup> {
  let group: MutationGroup | undefined;
  for await (const mutation of mutations) {
    if (!group) {
      group = [mutation];
      continue;
    }
    const order = compareRecords(group[0], mutation);
    if (order > 0) throw new TypeError("A segment's records are out of order");
    if (order === 0) {
      group.push(mutation);
      continue;
    }
    yield group;
    group = [mutation];
  }
  if (group) yield group;
}
