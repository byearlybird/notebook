import {
  applyMutation,
  confirmedEntry,
  confirmedKey,
  entityChanges,
  getEntities,
  outboxKey,
  parseMutation,
  readOutbox,
  readSyncMeta,
  sameValue,
  scanAll,
  SYNC_META_KEY,
} from "./state";
import type {
  EntityValue,
  Mutation,
  MutationGroup,
  PendingTransaction,
  StoredEntity,
  SyncMeta,
} from "./state";
import type {
  MutationEnvelope,
  PullResponse,
  SegmentProgress,
} from "@byearlybird/starling-protocol/sync";
import { absurd, Err, isRecord, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { FIRST_MUTATION_ID, LOG_START, newDeviceID } from "@byearlybird/starling-protocol/ids";
import type { DeviceID, Epoch, MutationID, Seq, SpaceID } from "@byearlybird/starling-protocol/ids";
import type { Entry, Key, StorageAdapter, StorageWriter } from "./storage";
import { ensureIndexes, indexChanges } from "./indexes";
import type { IndexSet } from "./indexes";
import { decryptPayload, decryptSegmentPart, encryptPayload } from "./encryption";
import type { AccountKey } from "./encryption";

// The relay owns the wire format; the database re-exports it as part of its sync API.
export type { MutationEnvelope, PullResponse };

/** The space's log holds changes from a newer schema epoch, so this client must update before it syncs again. */
export class SyncUpdateRequiredError extends Error {
  readonly epoch: Epoch;
  readonly requiredEpoch: Epoch;

  constructor(epoch: Epoch, requiredEpoch: Epoch) {
    super(`Sync requires schema epoch ${requiredEpoch}; this client is on epoch ${epoch}`);
    this.epoch = epoch;
    this.requiredEpoch = requiredEpoch;
    this.name = "SyncUpdateRequiredError";
  }
}

/** The storage already syncs with another space; its cursor and device ID mean nothing elsewhere. */
export class SpaceMismatchError extends Error {
  readonly boundSpaceID: SpaceID;
  readonly spaceID: SpaceID;

  constructor(boundSpaceID: SpaceID, spaceID: SpaceID) {
    super(`This database syncs with space ${boundSpaceID}, not ${spaceID}`);
    this.boundSpaceID = boundSpaceID;
    this.spaceID = spaceID;
    this.name = "SpaceMismatchError";
  }
}

/** A payload's contents before encryption: a transaction's mutations. */
export type MutationPayload = { mutations: Mutation[] };

export function parseJSON(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * A segment part's mutations. A part applies whole or not at all, like a
 * transaction, but may be empty, when what it folded left nothing.
 */
export function parseSegmentPartPayload(value: unknown): Result<Mutation[], ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "payload" });
  const { mutations } = value;
  if (!Array.isArray(mutations)) return Err({ kind: "invalid", label: "payload" });
  const parsed: Mutation[] = [];
  for (const input of mutations) {
    const mutation = parseMutation(input);
    if (!mutation.ok) return mutation;
    parsed.push(mutation.value);
  }
  return Ok(parsed);
}

/**
 * A transaction's mutations. It applies whole or not at all: one invalid
 * mutation makes every client skip all of it, and so does having none.
 */
export function parseMutationPayload(value: unknown): Result<Mutation[], ParseError> {
  const mutations = parseSegmentPartPayload(value);
  if (mutations.ok && !mutations.value.length) return Err({ kind: "invalid", label: "payload" });
  return mutations;
}

/** A decrypted payload's mutations, or an invalid transaction that every client skips. */
const pulled = (mutations: Result<Mutation[], ParseError>): PulledTransaction =>
  mutations.ok ? { kind: "mutations", mutations: mutations.value } : { kind: "invalid" };

/**
 * The pending transactions a client on `epoch` may send: everything before the
 * first one made on a newer epoch, by another handle on the same storage. Like
 * a pull, it then names that epoch in `requiredEpoch`. Transactions from earlier
 * epochs travel on this client's epoch, which reads them through its upgrades.
 */
export function sendablePending(
  pending: readonly PendingTransaction[],
  epoch: Epoch,
): { pending: PendingTransaction[]; requiredEpoch?: Epoch } {
  const newer = pending.findIndex((transaction) => transaction.epoch > epoch);
  return newer === -1
    ? { pending: [...pending] }
    : { pending: pending.slice(0, newer), requiredEpoch: pending[newer]!.epoch };
}

/** Payloads are encrypted just before they leave the client. */
export function encodePending(
  pending: readonly PendingTransaction[],
  { spaceID, deviceID, epoch }: { spaceID: SpaceID; deviceID: DeviceID; epoch: Epoch },
  key: AccountKey,
): Promise<MutationEnvelope[]> {
  return Promise.all(
    pending.map(async ({ mutationID, mutations }) => ({
      mutationID,
      epoch,
      ...(await encryptPayload(key, JSON.stringify({ mutations } satisfies MutationPayload), {
        spaceID,
        deviceID,
        mutationID,
        epoch,
      })),
    })),
  );
}

const sameProgress = (left: SegmentProgress | undefined, right: SegmentProgress | undefined) =>
  left === right || (!!left && !!right && left.end === right.end && left.applied === right.applied);

/**
 * Payloads are decrypted only after they arrive. Invalid transactions, and ones
 * that fail authentication, decode to undefined, and so do a segment's parts.
 * Each item must continue from where the last ended, except that a segment
 * covering the client's position starts over it from its first part: applying a
 * segment over a state that already holds the start of its range gives the same
 * result, since no update precedes its record's first creation in a log honest
 * clients write (docs/decisions/compaction.md). The page stops before the first item from a newer
 * epoch than `epoch`, which this client must not interpret; the result then
 * names that epoch in `requiredEpoch`. A segment's last part also acknowledges
 * the caller's own mutations it holds.
 */
export async function decodePull(
  pull: PullResponse,
  { spaceID, epoch }: { spaceID: SpaceID; epoch: Epoch },
  key: AccountKey,
): Promise<DecodedPull> {
  let cursor = pull.from;
  let cursorSegment = pull.fromSegment;
  let requiredEpoch: Epoch | undefined;
  const decoders: (() => Promise<PulledTransaction[]>)[] = [];
  page: for (const entry of pull.entries) {
    switch (entry.kind) {
      case "segment": {
        const { start, end, part, parts } = entry;
        const continues =
          start === cursor &&
          part === (cursorSegment?.applied ?? 0) &&
          (!cursorSegment || cursorSegment.end === end);
        // A merge may have replaced a segment partway applied; the new one must cover everything the old one did.
        const covers =
          part === 0 &&
          start <= cursor &&
          cursor < end &&
          (!cursorSegment || cursorSegment.end <= end);
        if (!(continues || covers) || part >= parts || end <= start)
          throw new TypeError("A segment's part is out of place");
        if (entry.epoch > epoch) {
          requiredEpoch = entry.epoch;
          break page;
        }
        const last = part === parts - 1;
        decoders.push(async () => {
          const text = await decryptSegmentPart(key, entry, {
            spaceID,
            start,
            end,
            epoch: entry.epoch,
            part,
            last,
          });
          const mutations = pulled(parseSegmentPartPayload(parseJSON(text)));
          return last && entry.mutationID
            ? [mutations, { kind: "acknowledged", mutationID: entry.mutationID }]
            : [mutations];
        });
        [cursor, cursorSegment] = last ? [end, undefined] : [start, { end, applied: part + 1 }];
        break;
      }
      case "entry": {
        if (entry.seq <= cursor || cursorSegment)
          throw new TypeError("A log entry is out of place");
        if (entry.epoch > epoch) {
          requiredEpoch = entry.epoch;
          break page;
        }
        const context = {
          spaceID,
          deviceID: entry.deviceID,
          mutationID: entry.mutationID,
          epoch: entry.epoch,
        };
        decoders.push(async () => [
          pulled(parseMutationPayload(parseJSON(await decryptPayload(key, entry, context)))),
        ]);
        cursor = entry.seq;
        break;
      }
      case "own-entry":
        if (entry.seq <= cursor || cursorSegment)
          throw new TypeError("A log entry is out of place");
        decoders.push(async () => [{ kind: "outbox", mutationID: entry.mutationID }]);
        cursor = entry.seq;
        break;
      default:
        return absurd(entry);
    }
  }
  const decoded: DecodedPull = {
    from: pull.from,
    cursor,
    transactions: (await Promise.all(decoders.map((decode) => decode()))).flat(),
  };
  if (pull.fromSegment) decoded.fromSegment = pull.fromSegment;
  if (cursorSegment) decoded.cursorSegment = cursorSegment;
  if (requiredEpoch) decoded.requiredEpoch = requiredEpoch;
  return decoded;
}

export async function initializeSyncState(store: StorageWriter): Promise<void> {
  if ((await store.get(SYNC_META_KEY)) !== undefined) return;
  if ((await store.scan({ prefix: [] }, { limit: 1 })).items.length)
    throw new Error("Expected empty storage for a new database");
  await store.putMany([
    {
      key: SYNC_META_KEY,
      value: {
        spaceID: null,
        deviceID: newDeviceID(),
        nextMutationID: FIRST_MUTATION_ID,
        cursor: LOG_START,
      } satisfies SyncMeta,
    },
  ]);
}

/**
 * `spaceID` is the space this database syncs with, null until it is bound to
 * one; `segment` is how far it has applied the segment at `cursor`, if partway
 * through one; `epoch` is the client's schema compatibility epoch.
 */
export type SyncPosition = {
  spaceID: SpaceID | null;
  deviceID: DeviceID;
  cursor: Seq;
  segment?: SegmentProgress;
  epoch: Epoch;
};
export interface SyncPort {
  /** Names the storage that other handles, such as other tabs, share; sync clients on one name elect a leader. */
  readonly sharedName?: string;
  getSyncPosition(): Promise<SyncPosition>;
  /**
   * Records the server space this database syncs with. Cursors and device IDs only
   * mean something within one space, so a database binds once: binding again to
   * the same space does nothing, and binding to another throws.
   */
  bindSpace(spaceID: SpaceID): Promise<void>;
  /** Unacknowledged local transactions after `after`, in the order they were made. */
  readPendingTransactions(after: MutationID | 0, limit: number): Promise<PendingTransaction[]>;
  /** Applies a decoded pull atomically. Returns false, changing nothing, if the cursor has moved on since `from`. */
  applyPull(pull: DecodedPull): Promise<boolean>;
}
/**
 * An incoming transaction: its decoded mutations, or an invalid one every
 * client skips; one of our own outbox transactions, which the server has now
 * confirmed; or, after a segment, the last of our own transactions it holds,
 * which apply no further mutations since the segment's already did.
 */
export type PulledTransaction =
  | { readonly kind: "mutations"; readonly mutations: Mutation[] }
  | { readonly kind: "invalid" }
  | { readonly kind: "outbox"; readonly mutationID: MutationID }
  | { readonly kind: "acknowledged"; readonly mutationID: MutationID };
/** A pull ready to apply, from `from` to `cursor`, each within a segment when the progress beside it says so. */
export type DecodedPull = {
  from: Seq;
  fromSegment?: SegmentProgress;
  cursor: Seq;
  cursorSegment?: SegmentProgress;
  transactions: PulledTransaction[];
  requiredEpoch?: Epoch;
};

export function readPendingTransactions(
  storage: StorageAdapter,
  after: MutationID | 0,
  limit: number,
): Promise<PendingTransaction[]> {
  return storage.read(async (store) =>
    (await store.scan({ prefix: ["outbox"] }, { limit, after: outboxKey(after) })).items.map(
      readOutbox,
    ),
  );
}

/** Groups mutations by entity, keeping their order. */
function groupByEntity(mutations: Iterable<Mutation>): Map<string, MutationGroup> {
  const groups = new Map<string, MutationGroup>();
  for (const mutation of mutations) {
    const key = JSON.stringify([mutation.collection, mutation.entityID]);
    const group = groups.get(key);
    if (group) group.push(mutation);
    else groups.set(key, [mutation]);
  }
  return groups;
}

/** One record a pull changes: the log's mutations advance its confirmed value, then its still-pending ones replay on top. */
type RecordRebase = {
  collection: string;
  entityID: string;
  incoming: Mutation[];
  pending: Mutation[];
};
/** What a pull changes, decided before reading any record: the outbox entries it confirms, and the records it rebases. */
type PullPlan = { confirmedOutbox: MutationID[]; records: RecordRebase[] };

function planPull(
  outbox: ReadonlyMap<MutationID, Mutation[]>,
  transactions: readonly PulledTransaction[],
): PullPlan {
  const incoming: Mutation[] = [];
  let acknowledged: MutationID | 0 = 0;
  let acknowledgedBySegment: MutationID | 0 = 0;
  for (const transaction of transactions) {
    switch (transaction.kind) {
      case "outbox": {
        const mutations = outbox.get(transaction.mutationID);
        if (!mutations)
          throw new Error(`Own transaction ${transaction.mutationID} is missing from the outbox`);
        acknowledged = transaction.mutationID;
        incoming.push(...mutations);
        break;
      }
      case "acknowledged":
        if (transaction.mutationID > acknowledged) acknowledged = transaction.mutationID;
        acknowledgedBySegment = acknowledged;
        break;
      case "mutations":
        incoming.push(...transaction.mutations);
        break;
      case "invalid":
        break;
      default:
        return absurd(transaction);
    }
  }
  // The server keeps each device's order, so everything up to our last mutation in this page is confirmed.
  const confirmedOutbox: MutationID[] = [];
  const stillPending: Mutation[] = [];
  // Records whose pending mutations a segment confirmed: their visible value drops those mutations.
  const confirmedBySegment: Mutation[] = [];
  for (const [mutationID, mutations] of outbox) {
    if (mutationID <= acknowledged) confirmedOutbox.push(mutationID);
    else stillPending.push(...mutations);
    if (mutationID <= acknowledgedBySegment) confirmedBySegment.push(...mutations);
  }
  const pending = groupByEntity(stillPending);

  const records = new Map<string, RecordRebase>();
  for (const [key, group] of groupByEntity(incoming)) {
    const [{ collection, entityID }] = group;
    records.set(key, { collection, entityID, incoming: group, pending: pending.get(key) ?? [] });
  }
  for (const [key, [{ collection, entityID }]] of groupByEntity(confirmedBySegment)) {
    if (records.has(key)) continue;
    records.set(key, { collection, entityID, incoming: [], pending: pending.get(key) ?? [] });
  }
  return { confirmedOutbox, records: [...records.values()] };
}

/** The storage changes that move each record to its rebased value, and the collections whose visible records change. */
function rebase(
  records: readonly (StoredEntity & { target: RecordRebase })[],
  indexes: IndexSet,
): { puts: Entry[]; removes: Key[]; changedCollections: Set<string> } {
  const puts: Entry[] = [];
  const removes: Key[] = [];
  const changedCollections = new Set<string>();
  for (const { target, value: current, confirmed: storedConfirmed } of records) {
    const { collection, entityID } = target;
    // Without pending mutations, the visible value is the confirmed one.
    let confirmed = storedConfirmed === false ? current : storedConfirmed;
    for (const mutation of target.incoming) confirmed = applyMutation(confirmed, mutation);
    let next: EntityValue = confirmed;
    for (const mutation of target.pending) next = applyMutation(next, mutation);
    if (target.pending.length) puts.push(confirmedEntry(collection, entityID, confirmed));
    else if (storedConfirmed !== false) removes.push(confirmedKey(collection, entityID));
    if (sameValue(current, next)) continue;
    for (const changes of [
      entityChanges(collection, entityID, current, next),
      indexChanges(indexes, collection, entityID, current, next),
    ]) {
      puts.push(...changes.puts);
      removes.push(...changes.removes);
    }
    changedCollections.add(collection);
  }
  return { puts, removes, changedCollections };
}

/**
 * Rebases local state onto the server log. For each affected entity the
 * confirmed value advances through the incoming mutations in order, then the
 * remaining pending mutations replay on top to give the visible value. Our own
 * transactions in the log leave the outbox. Transactions arrive whole, so a
 * pull never shows part of one.
 */
export function applyPull(
  storage: StorageAdapter,
  pull: DecodedPull,
  indexes: IndexSet,
): Promise<{ applied: boolean; changedCollections: Set<string> }> {
  return storage.write(async (store) => {
    const meta = await readSyncMeta(store);
    if (meta.cursor !== pull.from || !sameProgress(meta.segment, pull.fromSegment))
      return { applied: false, changedCollections: new Set<string>() };
    await ensureIndexes(store, indexes);

    const outbox = new Map<MutationID, Mutation[]>();
    for await (const entry of scanAll(store, ["outbox"])) {
      const { mutationID, mutations } = readOutbox(entry);
      outbox.set(mutationID, mutations);
    }
    const plan = planPull(outbox, pull.transactions);
    const { puts, removes, changedCollections } = rebase(
      await getEntities(store, plan.records),
      indexes,
    );
    const { segment: _, ...rest } = meta;
    puts.push({
      key: SYNC_META_KEY,
      value: {
        ...rest,
        cursor: pull.cursor,
        ...(pull.cursorSegment && { segment: pull.cursorSegment }),
      } satisfies SyncMeta,
    });
    removes.unshift(...plan.confirmedOutbox.map(outboxKey));
    if (removes.length) await store.removeMany(removes);
    await store.putMany(puts);
    return { applied: true, changedCollections };
  });
}

export function readSyncPosition(storage: StorageAdapter): Promise<Omit<SyncPosition, "epoch">> {
  return storage.read(async (store) => {
    const { spaceID, deviceID, cursor, segment } = await readSyncMeta(store);
    return { spaceID, deviceID, cursor, ...(segment && { segment }) };
  });
}

export function bindSpace(storage: StorageAdapter, spaceID: SpaceID): Promise<void> {
  return storage.write(async (store) => {
    const meta = await readSyncMeta(store);
    if (meta.spaceID === spaceID) return;
    if (meta.spaceID !== null) throw new SpaceMismatchError(meta.spaceID, spaceID);
    await store.putMany([{ key: SYNC_META_KEY, value: { ...meta, spaceID } satisfies SyncMeta }]);
  });
}
