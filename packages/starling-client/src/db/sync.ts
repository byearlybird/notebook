import {
  applyMutation,
  confirmedEntry,
  entityChanges,
  execAll,
  getEntities,
  parseMutation,
  readOutbox,
  readSyncMeta,
  removeConfirmed,
  sameValue,
  writeSyncMeta,
} from "./state";
import type {
  EntityValue,
  Mutation,
  MutationGroup,
  PendingTransaction,
  StoredEntity,
  SyncMeta,
} from "./state";
import type { MutationEnvelope, PullResponse } from "@byearlybird/starling-protocol/sync";
import { absurd, Err, isRecord, parseArray } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { FIRST_MUTATION_ID, LOG_START, newDeviceID } from "@byearlybird/starling-protocol/ids";
import type { DeviceID, Epoch, MutationID, Seq, SpaceID } from "@byearlybird/starling-protocol/ids";
import type { Database, Transaction } from "@byearlybird/sqlite";
import type { Sql } from "./sql";
import { decryptPayload, ENCRYPTED_FORMAT, encryptPayload, INCREMENT_FORMAT } from "./encryption";
import type { PayloadFormat } from "./encryption";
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
 * A transaction's mutations. It applies whole or not at all: one invalid
 * mutation makes every client skip all of it, and so does having none.
 */
export function parseMutationPayload(value: unknown): Result<Mutation[], ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "payload" });
  const mutations = parseArray(value.mutations, parseMutation, "payload");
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
 * epochs travel on this client's epoch.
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

/** The newest format a transaction needs: only one with increments needs `INCREMENT_FORMAT`. */
function payloadFormat(mutations: readonly Mutation[]): PayloadFormat {
  return mutations.some((mutation) => mutation.kind === "increment")
    ? INCREMENT_FORMAT
    : ENCRYPTED_FORMAT;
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
      ...(await encryptPayload(
        key,
        JSON.stringify({ mutations } satisfies MutationPayload),
        { spaceID, deviceID, mutationID, epoch },
        payloadFormat(mutations),
      )),
    })),
  );
}

/**
 * Payloads are decrypted only after they arrive. Invalid transactions, and ones
 * that fail authentication, decode to undefined. Each entry must come after the
 * last. The page stops before the first entry from a newer epoch than `epoch`,
 * which this client must not interpret; the result then names that epoch in
 * `requiredEpoch`.
 */
export async function decodePull(
  pull: PullResponse,
  { spaceID, epoch }: { spaceID: SpaceID; epoch: Epoch },
  key: AccountKey,
): Promise<DecodedPull> {
  let cursor = pull.from;
  let requiredEpoch: Epoch | undefined;
  const decoders: (() => Promise<PulledTransaction[]>)[] = [];
  page: for (const entry of pull.entries) {
    switch (entry.kind) {
      case "entry": {
        if (entry.seq <= cursor) throw new TypeError("A log entry is out of place");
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
        if (entry.seq <= cursor) throw new TypeError("A log entry is out of place");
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
  if (requiredEpoch) decoded.requiredEpoch = requiredEpoch;
  return decoded;
}

/** Gives new storage its sync state. Storage that holds data but no sync state was not this database's. */
export async function initializeSyncState(tx: Transaction): Promise<void> {
  if ((await tx.exec("SELECT 1 FROM meta WHERE key = 'sync'")).length) return;
  const [held] = await tx.exec(
    "SELECT EXISTS (SELECT 1 FROM records) OR EXISTS (SELECT 1 FROM deleted) OR EXISTS (SELECT 1 FROM outbox) AS held",
  );
  if (held!.held) throw new Error("Expected empty storage for a new database");
  const meta: SyncMeta = {
    spaceID: null,
    deviceID: newDeviceID(),
    nextMutationID: FIRST_MUTATION_ID,
    cursor: LOG_START,
  };
  await execAll(tx, [writeSyncMeta(meta)]);
}

/**
 * `spaceID` is the space this database syncs with, null until it is bound to
 * one; `epoch` is the client's schema compatibility epoch.
 */
export type SyncPosition = {
  spaceID: SpaceID | null;
  deviceID: DeviceID;
  cursor: Seq;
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
 * client skips; or one of our own outbox transactions, which the server has now
 * confirmed.
 */
type PulledTransaction =
  | { readonly kind: "mutations"; readonly mutations: Mutation[] }
  | { readonly kind: "invalid" }
  | { readonly kind: "outbox"; readonly mutationID: MutationID };
/** A pull ready to apply, from `from` to `cursor`. */
export type DecodedPull = {
  from: Seq;
  cursor: Seq;
  transactions: PulledTransaction[];
  requiredEpoch?: Epoch;
};

export async function readPendingTransactions(
  storage: Database,
  after: MutationID | 0,
  limit: number,
): Promise<PendingTransaction[]> {
  const rows = await storage.exec(
    "SELECT mutation_id, epoch, mutations FROM outbox WHERE mutation_id > ? ORDER BY mutation_id LIMIT ?",
    [after, limit],
  );
  return rows.map(readOutbox);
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
  for (const [mutationID, mutations] of outbox) {
    if (mutationID <= acknowledged) confirmedOutbox.push(mutationID);
    else stillPending.push(...mutations);
  }
  const pending = groupByEntity(stillPending);

  const records = new Map<string, RecordRebase>();
  for (const [key, group] of groupByEntity(incoming)) {
    const [{ collection, entityID }] = group;
    records.set(key, { collection, entityID, incoming: group, pending: pending.get(key) ?? [] });
  }
  return { confirmedOutbox, records: [...records.values()] };
}

/** The statements that move each record to its rebased value, and the collections whose visible records change. */
function rebase(records: readonly (StoredEntity & { target: RecordRebase })[]): {
  statements: Sql[];
  changedCollections: Set<string>;
} {
  const statements: Sql[] = [];
  const changedCollections = new Set<string>();
  for (const { target, value: current, confirmed: storedConfirmed } of records) {
    const { collection, entityID } = target;
    // Without pending mutations, the visible value is the confirmed one.
    let confirmed = storedConfirmed === false ? current : storedConfirmed;
    for (const mutation of target.incoming) confirmed = applyMutation(confirmed, mutation);
    let next: EntityValue = confirmed;
    for (const mutation of target.pending) next = applyMutation(next, mutation);
    if (target.pending.length) statements.push(confirmedEntry(collection, entityID, confirmed));
    else if (storedConfirmed !== false) statements.push(removeConfirmed(collection, entityID));
    if (sameValue(current, next)) continue;
    statements.push(...entityChanges(collection, entityID, current, next));
    changedCollections.add(collection);
  }
  return { statements, changedCollections };
}

/**
 * Rebases local state onto the server log. For each affected entity the
 * confirmed value advances through the incoming mutations in order, then the
 * remaining pending mutations replay on top to give the visible value. Our own
 * transactions in the log leave the outbox. Transactions arrive whole, so a
 * pull never shows part of one.
 */
export function applyPull(
  storage: Database,
  pull: DecodedPull,
): Promise<{ applied: boolean; changedCollections: Set<string> }> {
  return storage.transaction(async (tx) => {
    const meta = await readSyncMeta(tx);
    if (meta.cursor !== pull.from) return { applied: false, changedCollections: new Set<string>() };

    const outbox = new Map<MutationID, Mutation[]>();
    for (const row of await tx.exec(
      "SELECT mutation_id, epoch, mutations FROM outbox ORDER BY mutation_id",
    )) {
      const { mutationID, mutations } = readOutbox(row);
      outbox.set(mutationID, mutations);
    }
    const plan = planPull(outbox, pull.transactions);
    const { statements, changedCollections } = rebase(await getEntities(tx, plan.records));
    await execAll(tx, [
      ...plan.confirmedOutbox.map((mutationID) => ({
        sql: "DELETE FROM outbox WHERE mutation_id = ?",
        params: [mutationID],
      })),
      ...statements,
      writeSyncMeta({ ...meta, cursor: pull.cursor }),
    ]);
    return { applied: true, changedCollections };
  });
}

export function readSyncPosition(storage: Database): Promise<Omit<SyncPosition, "epoch">> {
  return storage.transaction(async (tx) => {
    const { spaceID, deviceID, cursor } = await readSyncMeta(tx);
    return { spaceID, deviceID, cursor };
  });
}

export function bindSpace(storage: Database, spaceID: SpaceID): Promise<void> {
  return storage.transaction(async (tx) => {
    const meta = await readSyncMeta(tx);
    if (meta.spaceID === spaceID) return;
    if (meta.spaceID !== null) throw new SpaceMismatchError(meta.spaceID, spaceID);
    await execAll(tx, [writeSyncMeta({ ...meta, spaceID })]);
  });
}
