import {
  applyMutation,
  confirmedEntry,
  entityChanges,
  execAll,
  getEntities,
  parseRecordPayload,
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
  RecordPayload,
  SyncMeta,
} from "./state";
import { MAX_PUSH_BYTES } from "@byearlybird/starling-protocol/sync";
import type {
  PullPage,
  PushedRecord,
  PushRequest,
  StoredRecord,
} from "@byearlybird/starling-protocol/sync";
import {
  FIRST_MUTATION_ID,
  MAX_PAYLOAD_BYTES,
  newDeviceID,
  nextVersion,
  UNWRITTEN,
} from "@byearlybird/starling-protocol/ids";
import type {
  DeviceID,
  Epoch,
  Label,
  MutationID,
  SpaceID,
  Version,
} from "@byearlybird/starling-protocol/ids";
import type { Database, Transaction } from "./sqlite";
import type { Sql } from "./sql";
import { decryptRecord, encryptedLength, encryptRecord, labelRecord } from "./encryption";
import type { AccountKey } from "./encryption";
import type { JsonObject } from "./storage";

// Sync through the relay's record store (docs/decisions/record-store.md): the relay keeps each
// record's current value and the version that wrote it. A push writes whole records over the
// versions they were computed from, which the relay checks, so every write lands on the value it
// was computed from, as each transaction in a log folds onto the state before it.

/** The space holds changes from a newer schema epoch, so this client must update before it syncs again. */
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

/**
 * A pending transaction outgrew what the relay accepts once rebased: commits check a record's
 * value as it stood then, but another device's fields plus this one's can together exceed it. The
 * relay would refuse the push for good, so it is not sent: sync still pulls, and the outbox waits
 * behind it until a write elsewhere shrinks the record.
 */
export class RecordTooLargeError extends Error {
  readonly collection: string | undefined;
  readonly entityID: string | undefined;

  constructor(message: string, record?: { collection: string; entityID: string }) {
    super(message);
    this.collection = record?.collection;
    this.entityID = record?.entityID;
    this.name = "RecordTooLargeError";
  }
}

function parseJSON(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** One key per record, for maps of records across collections. */
export const recordKey = (collection: string, entityID: string): string =>
  JSON.stringify([collection, entityID]);

/** Groups mutations by entity, keeping their order. */
function groupByEntity(mutations: Iterable<Mutation>): Map<string, MutationGroup> {
  const groups = new Map<string, MutationGroup>();
  for (const mutation of mutations) {
    const key = recordKey(mutation.collection, mutation.entityID);
    const group = groups.get(key);
    if (group) group.push(mutation);
    else groups.set(key, [mutation]);
  }
  return groups;
}

/** What the relay last confirmed of a record: the version that wrote it and its value. */
export type ConfirmedRecord = { version: Version; value: EntityValue };
/**
 * What a push asks of one record: to write its whole new value, computed over the confirmed one at
 * version `base`, or only to check it is still at `base`, for a record the push leaves as it was.
 * Either fails the push once the record has moved past `base`, so a push applies only to the
 * values it was computed from, even those it does not change.
 */
export type RecordWrite =
  | {
      readonly kind: "write";
      readonly collection: string;
      readonly entityID: string;
      readonly base: Version;
      readonly value: JsonObject | null;
    }
  | {
      readonly kind: "check";
      readonly collection: string;
      readonly entityID: string;
      readonly base: Version;
    };
/** A record as a pull returns it: its whole value as the write at `version` left it. */
export type PulledRecord = {
  collection: string;
  entityID: string;
  version: Version;
  value: JsonObject | null;
};

/** A value after mutations, applied in order. */
export function replay(value: EntityValue, mutations: Iterable<Mutation>): EntityValue {
  let next = value;
  for (const mutation of mutations) next = applyMutation(next, mutation);
  return next;
}

/**
 * What carries pending transactions to the relay, all applying together: each record they touch,
 * with its mutations replayed over its confirmed value. A record they leave as it was, such as one
 * only updated before anyone created it, is only checked.
 */
export function recordWrites(
  transactions: readonly PendingTransaction[],
  confirmedOf: (collection: string, entityID: string) => ConfirmedRecord,
): RecordWrite[] {
  const writes: RecordWrite[] = [];
  const mutations = transactions.flatMap((transaction) => transaction.mutations);
  for (const group of groupByEntity(mutations).values()) {
    const [{ collection, entityID }] = group;
    const { version, value } = confirmedOf(collection, entityID);
    const next = replay(value, group);
    if (next === undefined || sameValue(value, next))
      writes.push({ kind: "check", collection, entityID, base: version });
    else writes.push({ kind: "write", collection, entityID, base: version, value: next });
  }
  return writes;
}

/** A record's payload before encryption. */
const recordPayload = (collection: string, entityID: string, value: JsonObject | null) =>
  JSON.stringify({ collection, entityID, value } satisfies RecordPayload);
const utf8 = new TextEncoder();
/** How long a record's payload is once encrypted. */
const recordPayloadLength = (collection: string, entityID: string, value: JsonObject | null) =>
  encryptedLength(utf8.encode(recordPayload(collection, entityID, value)).byteLength);

/**
 * The longest run of pending transactions, from the first, whose writes fit `maxBytes` of
 * payload, and those writes; always at least the first transaction, however large, which its
 * commit kept within what the relay accepts.
 */
export function planPush(
  pending: readonly PendingTransaction[],
  confirmedOf: (collection: string, entityID: string) => ConfirmedRecord,
  maxBytes: number,
): { transactions: PendingTransaction[]; writes: RecordWrite[] } {
  // Each record's value so far, and the payload length it would take.
  const values = new Map<string, { value: EntityValue; length: number }>();
  let total = 0;
  let count = 0;
  for (const { mutations } of pending) {
    const changed = new Map<string, { value: EntityValue; length: number }>();
    let next = total;
    for (const [key, group] of groupByEntity(mutations)) {
      const [{ collection, entityID }] = group;
      const before = changed.get(key) ?? values.get(key);
      const value = replay(before ? before.value : confirmedOf(collection, entityID).value, group);
      const length = value === undefined ? 0 : recordPayloadLength(collection, entityID, value);
      next += length - (before?.length ?? 0);
      changed.set(key, { value, length });
    }
    if (count > 0 && next > maxBytes) break;
    for (const [key, entry] of changed) values.set(key, entry);
    total = next;
    count++;
  }
  const transactions = pending.slice(0, count);
  return { transactions, writes: recordWrites(transactions, confirmedOf) };
}

/**
 * What a pull to the relay's head changes. The relay applied this device's transactions up to
 * `acknowledged`, so they leave the outbox; the records they wrote are among the pulled ones,
 * since each was written after the cursor. The rest stay pending, by record.
 */
export function settleOutbox(
  outbox: readonly PendingTransaction[],
  acknowledged: MutationID | 0,
): { confirmedOutbox: MutationID[]; pending: Map<string, MutationGroup> } {
  const confirmedOutbox: MutationID[] = [];
  const stillPending: Mutation[] = [];
  for (const { mutationID, mutations } of outbox) {
    if (mutationID <= acknowledged) confirmedOutbox.push(mutationID);
    else stillPending.push(...mutations);
  }
  return { confirmedOutbox, pending: groupByEntity(stillPending) };
}

/**
 * A record after a pull: the pulled value becomes its confirmed one, unless this device already
 * holds that version or a later one, and its pending mutations replay on top to give the visible one.
 */
export function rebaseRecord(
  confirmed: ConfirmedRecord,
  pulled: PulledRecord | undefined,
  pending: readonly Mutation[],
): { confirmed: ConfirmedRecord; visible: EntityValue } {
  const next =
    pulled && pulled.version > confirmed.version
      ? { version: pulled.version, value: pulled.value }
      : confirmed;
  return { confirmed: next, visible: replay(next.value, pending) };
}

/** A record as the relay names it. */
export type RecordTarget = { collection: string; entityID: string; label: Label };

/** Every record that pending transactions touch, with its label under `labelKey`. */
export function recordTargets(
  pending: readonly PendingTransaction[],
  labelKey: CryptoKey,
): Promise<RecordTarget[]> {
  const records = groupByEntity(pending.flatMap((transaction) => transaction.mutations)).values();
  return Promise.all(
    [...records].map(async ([{ collection, entityID }]) => ({
      collection,
      entityID,
      label: await labelRecord(labelKey, collection, entityID),
    })),
  );
}

/** What the relay refuses for good among records sent in one push: one too large once encrypted, or all of them. */
export type Oversize =
  | { kind: "record"; collection: string; entityID: string; length: number }
  | { kind: "push"; length: number };

/**
 * The one size rule, so a commit (checking its records as it leaves them) and a push (checking
 * them once rebased) never disagree about what the relay accepts.
 */
export function findOversize(
  records: Iterable<{ collection: string; entityID: string; value: EntityValue }>,
): Oversize | undefined {
  let total = 0;
  for (const { collection, entityID, value } of records) {
    if (value === undefined) continue;
    const length = recordPayloadLength(collection, entityID, value);
    if (length > MAX_PAYLOAD_BYTES) return { kind: "record", collection, entityID, length };
    total += length;
  }
  return total > MAX_PUSH_BYTES ? { kind: "push", length: total } : undefined;
}

/** Why the relay would refuse a push of `writes` for good, if it would. */
export function oversizedPush(writes: readonly RecordWrite[]): RecordTooLargeError | undefined {
  const oversize = findOversize(writes.filter((write) => write.kind === "write"));
  if (!oversize) return undefined;
  if (oversize.kind === "record")
    return new RecordTooLargeError(
      `Record ${oversize.entityID} in ${oversize.collection} takes ${oversize.length} bytes once encrypted after merging other devices' changes; a record can sync at most ${MAX_PAYLOAD_BYTES}`,
      oversize,
    );
  return new RecordTooLargeError(
    `A transaction's records take ${oversize.length} bytes once encrypted after merging other devices' changes; a push can carry at most ${MAX_PUSH_BYTES}`,
  );
}

/** Encrypts a push's writes; it carries every transaction up to its last. */
export async function encodePush(
  { transactions, writes }: { transactions: readonly PendingTransaction[]; writes: RecordWrite[] },
  labelOf: (collection: string, entityID: string) => Label,
  { spaceID, deviceID, epoch }: { spaceID: SpaceID; deviceID: DeviceID; epoch: Epoch },
  key: AccountKey,
): Promise<PushRequest> {
  const last = transactions.at(-1);
  if (!last) throw new Error("A push carries at least one transaction");
  const { mutationID } = last;
  const records = await Promise.all(
    writes.map(async (write): Promise<PushedRecord> => {
      const label = labelOf(write.collection, write.entityID);
      if (write.kind === "check") return { kind: "check", label, base: write.base };
      const text = recordPayload(write.collection, write.entityID, write.value);
      const sealed = await encryptRecord(key, text, {
        spaceID,
        label,
        deviceID,
        mutationID,
        epoch,
      });
      return { kind: "write", label, base: write.base, ...sealed };
    }),
  );
  return { deviceID, mutationID, epoch, records };
}

/**
 * A pulled row once decrypted: the record it holds, or an invalid one, whose payload failed
 * authentication or does not name the record its label does. Every client skips an invalid row's
 * value but keeps its version, so pushes to its record still build on the relay's latest.
 */
export type DecodedRow =
  | ({ readonly kind: "record"; readonly label: Label } & PulledRecord)
  | { readonly kind: "invalid"; readonly label: Label; readonly version: Version };

async function decodeRow(
  row: StoredRecord,
  spaceID: SpaceID,
  key: AccountKey,
): Promise<DecodedRow> {
  const { label, version, deviceID, mutationID, epoch } = row;
  const invalid: DecodedRow = { kind: "invalid", label, version };
  const text = await decryptRecord(key, row, { spaceID, label, deviceID, mutationID, epoch });
  const payload = parseRecordPayload(parseJSON(text));
  if (!payload.ok) return invalid;
  const { collection, entityID, value } = payload.value;
  if ((await labelRecord(key.labelKey, collection, entityID)) !== label) return invalid;
  return { kind: "record", label, version, collection, entityID, value };
}

/**
 * A pull page decrypted, or the newer epoch one of its records was written in, which this client
 * must not interpret. Throws for a payload format it cannot read yet, and for a key it does not hold.
 */
export async function decodePage(
  page: PullPage,
  { spaceID, epoch }: { spaceID: SpaceID; epoch: Epoch },
  key: AccountKey,
): Promise<
  | { readonly kind: "rows"; readonly rows: DecodedRow[] }
  | { readonly kind: "newer-epoch"; readonly epoch: Epoch }
> {
  const newer = page.records.find((record) => record.epoch > epoch);
  if (newer) return { kind: "newer-epoch", epoch: newer.epoch };
  return {
    kind: "rows",
    rows: await Promise.all(page.records.map((row) => decodeRow(row, spaceID, key))),
  };
}

/** Gives new storage its sync state. Storage that holds data but no sync state was not this database's. */
export async function initializeSyncState(tx: Transaction): Promise<void> {
  if ((await tx.exec("SELECT 1 FROM meta WHERE key = 'sync'")).length) return;
  const [held] = await tx.exec(
    "SELECT EXISTS (SELECT 1 FROM records) OR EXISTS (SELECT 1 FROM deleted) OR EXISTS (SELECT 1 FROM outbox) OR EXISTS (SELECT 1 FROM versions) AS held",
  );
  if (held!.held) throw new Error("Expected empty storage for a new database");
  const meta: SyncMeta = {
    spaceID: null,
    deviceID: newDeviceID(),
    nextMutationID: FIRST_MUTATION_ID,
    pushedThrough: 0,
    cursor: UNWRITTEN,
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
  cursor: Version;
  epoch: Epoch;
};
export interface SyncPort {
  getSyncPosition(): Promise<SyncPosition>;
  /**
   * Records the server space this database syncs with. Cursors and device IDs only
   * mean something within one space, so a database binds once: binding again to
   * the same space does nothing, and binding to another throws.
   */
  bindSpace(spaceID: SpaceID): Promise<void>;
  /** The first `limit` unacknowledged local transactions, in the order they were made. */
  readPendingTransactions(limit: number): Promise<PendingTransaction[]>;
  /** Records that a push ending at `through` is about to be sent, before it is. */
  beginPush(through: MutationID): Promise<void>;
  /** The confirmed value and version of each target, by `recordKey`. */
  readConfirmed(targets: readonly RecordTarget[]): Promise<Map<string, ConfirmedRecord>>;
  /** Applies a decoded pull atomically. Returns false, changing nothing, if the cursor has moved on since `from`. */
  applyPull(pull: DecodedPull): Promise<boolean>;
}
/**
 * A pull to the relay's head, from `from` to `cursor`, ready to apply: each record written since,
 * once, and the device's last mutation ID the relay applied, read with the last page.
 */
export type DecodedPull = {
  from: Version;
  cursor: Version;
  acknowledged: MutationID | 0;
  rows: DecodedRow[];
};

/**
 * Applies a mutation the way another device's write of it would arrive in a pull: its record's
 * whole value, replayed over the confirmed one, at the next version, labelled under `labelKey`. A
 * mutation that leaves its record unknown writes nothing. Returns false, changing nothing, if a
 * pull moved the cursor on meanwhile.
 */
export async function receiveAsPull(
  port: SyncPort,
  labelKey: CryptoKey,
  mutation: Mutation,
): Promise<boolean> {
  const { collection, entityID } = mutation;
  const label = await labelRecord(labelKey, collection, entityID);
  const { cursor } = await port.getSyncPosition();
  const records = await port.readConfirmed([{ collection, entityID, label }]);
  const value = replay(records.get(recordKey(collection, entityID))?.value, [mutation]);
  if (value === undefined) return true;
  const version = nextVersion(cursor);
  return port.applyPull({
    from: cursor,
    cursor: version,
    acknowledged: 0,
    rows: [{ kind: "record", label, version, collection, entityID, value }],
  });
}

export async function readPendingTransactions(
  storage: Database,
  limit: number,
): Promise<PendingTransaction[]> {
  const rows = await storage.exec(
    "SELECT mutation_id, mutations FROM outbox ORDER BY mutation_id LIMIT ?",
    [limit],
  );
  return rows.map(readOutbox);
}

/** The local versions of records by label; a record without one has never been confirmed. */
async function readVersions(
  tx: Transaction,
  labels: readonly Label[],
): Promise<Map<Label, Version>> {
  if (!labels.length) return new Map();
  const rows = await tx.exec(
    "SELECT label, version FROM versions WHERE label IN (SELECT value FROM json_each(?))",
    [JSON.stringify(labels)],
  );
  // Only this database writes the table, from labels and versions it parsed.
  return new Map(rows.map((row) => [row.label as Label, row.version as Version]));
}

export function readConfirmed(
  storage: Database,
  targets: readonly RecordTarget[],
): Promise<Map<string, ConfirmedRecord>> {
  return storage.transaction(async (tx) => {
    const versions = await readVersions(
      tx,
      targets.map(({ label }) => label),
    );
    const records = new Map<string, ConfirmedRecord>();
    for (const { target, value, confirmed } of await getEntities(tx, targets)) {
      records.set(recordKey(target.collection, target.entityID), {
        version: versions.get(target.label) ?? UNWRITTEN,
        // Without pending mutations, the visible value is the confirmed one.
        value: confirmed === false ? value : confirmed,
      });
    }
    return records;
  });
}

/** A record a pull changes: its pulled row, if it has one, and its pending mutations. */
type PullTarget = {
  collection: string;
  entityID: string;
  label: Label | undefined;
  pulled: PulledRecord | undefined;
};

/**
 * Rebases local state onto the relay's records. Each pulled record's value becomes its confirmed
 * one, and its pending mutations replay on top to give the visible value. Our own transactions the
 * relay applied leave the outbox. The pull reaches the relay's head, so it shows every transaction
 * whole.
 *
 * The relay acknowledging a mutation ID this database never sent means the storage is behind what
 * its device ID did: restored from a backup, copied from a device still in use, or missing commits
 * after a power loss. The relay would answer a push of those IDs as a retry and write nothing, so
 * the database takes a new device ID, and everything in its outbox stays pending to be sent under
 * it. A transaction the relay did hold is then sent again and replays over its records' current
 * values, as an edit made offline would: a create or delete changes nothing, and an update sets
 * its fields once more.
 *
 * Two live copies sharing a device ID are caught only when one pulls after the other pushed. If
 * the other pushes between this one's pull and its push of the same mutation ID, the relay takes
 * this push for a retry, the next pull acknowledges an ID this database did send, and its
 * transaction leaves the outbox unsynced. Closing that needs the relay to compare a retried
 * mutation with the one it holds.
 */
export function applyPull(
  storage: Database,
  pull: DecodedPull,
): Promise<{ applied: boolean; changedCollections: Set<string> }> {
  return storage.transaction(async (tx) => {
    const changedCollections = new Set<string>();
    const storedMeta = await readSyncMeta(tx);
    if (storedMeta.cursor !== pull.from) return { applied: false, changedCollections };
    const behindRelay = pull.acknowledged > storedMeta.pushedThrough;
    if (behindRelay)
      console.warn(
        `The relay holds transaction ${pull.acknowledged} of this device, which sent only up to ${storedMeta.pushedThrough}; syncing as a new device`,
      );
    const meta: SyncMeta = behindRelay
      ? { ...storedMeta, deviceID: newDeviceID(), pushedThrough: 0 }
      : storedMeta;
    const acknowledged = behindRelay ? 0 : pull.acknowledged;
    // Most pulls, such as each idle sync attempt's, bring nothing and acknowledge nothing new:
    // skip scanning the outbox and writing the unchanged cursor.
    if (!behindRelay && !pull.rows.length && pull.cursor === meta.cursor) {
      const confirmed = await tx.exec("SELECT 1 FROM outbox WHERE mutation_id <= ? LIMIT 1", [
        acknowledged,
      ]);
      if (!confirmed.length) return { applied: true, changedCollections };
    }

    const outbox = (
      await tx.exec("SELECT mutation_id, mutations FROM outbox ORDER BY mutation_id")
    ).map(readOutbox);
    const { confirmedOutbox, pending } = settleOutbox(outbox, acknowledged);
    const targets = new Map<string, PullTarget>();
    // Records our acknowledged transactions wrote are pulled too; these only lose their pending copy.
    for (const { mutationID, mutations } of outbox) {
      if (mutationID > acknowledged) break;
      for (const { collection, entityID } of mutations)
        targets.set(recordKey(collection, entityID), {
          collection,
          entityID,
          label: undefined,
          pulled: undefined,
        });
    }
    for (const row of pull.rows) {
      if (row.kind !== "record") continue;
      const { collection, entityID, label } = row;
      targets.set(recordKey(collection, entityID), { collection, entityID, label, pulled: row });
    }
    const versions = await readVersions(
      tx,
      pull.rows.map(({ label }) => label),
    );

    const statements: Sql[] = [];
    for (const { target, value: current, confirmed: stored } of await getEntities(tx, [
      ...targets.values(),
    ])) {
      const { collection, entityID, label, pulled } = target;
      const key = recordKey(collection, entityID);
      const recordPending = pending.get(key) ?? [];
      // A record with no pulled row keeps its confirmed value, whatever its version.
      const version = label === undefined ? UNWRITTEN : (versions.get(label) ?? UNWRITTEN);
      const confirmed = {
        version,
        // Without pending mutations, the visible value is the confirmed one.
        value: stored === false ? current : stored,
      };
      const next = rebaseRecord(confirmed, pulled, recordPending);
      if (recordPending.length)
        statements.push(confirmedEntry(collection, entityID, next.confirmed.value));
      else if (stored !== false) statements.push(removeConfirmed(collection, entityID));
      if (sameValue(current, next.visible)) continue;
      statements.push(...entityChanges(collection, entityID, current, next.visible));
      changedCollections.add(collection);
    }
    for (const { label, version } of pull.rows)
      if (version > (versions.get(label) ?? UNWRITTEN))
        statements.push({
          sql: "INSERT OR REPLACE INTO versions VALUES (?, ?)",
          params: [label, version],
        });
    await execAll(tx, [
      ...confirmedOutbox.map((mutationID) => ({
        sql: "DELETE FROM outbox WHERE mutation_id = ?",
        params: [mutationID],
      })),
      ...statements,
      writeSyncMeta({ ...meta, cursor: pull.cursor }),
    ]);
    return { applied: true, changedCollections };
  });
}

export function beginPush(storage: Database, through: MutationID): Promise<void> {
  return storage.transaction(async (tx) => {
    const meta = await readSyncMeta(tx);
    if (through <= meta.pushedThrough) return;
    await execAll(tx, [writeSyncMeta({ ...meta, pushedThrough: through })]);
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
