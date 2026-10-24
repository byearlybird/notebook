import { DurableObject } from "cloudflare:workers";
import { parseSegmentInfo } from "@byearlybird/starling-protocol/sync";
import type {
  CommitRequest,
  CommitResult,
  CompactionInput,
  CompactionJob,
  FeedMessage,
  JobResult,
  LogEntry,
  OwnLogEntry,
  PlanRequest,
  PullRequest,
  PullResult,
  PushRequest,
  PushResult,
  ReadLogRequest,
  ReadLogResult,
  ReadSegmentRequest,
  ReadSegmentResult,
  SegmentInfo,
  SegmentPart,
  SegmentProgress,
  UploadRequest,
} from "@byearlybird/starling-protocol/sync";
import type { BlobPage, StoredBlob } from "@byearlybird/starling-protocol/files";
import { FIRST_EPOCH, LOG_START, newJobID, nextSeq } from "@byearlybird/starling-protocol/ids";
import type {
  BlobID,
  Ciphertext,
  DeviceID,
  Epoch,
  JobID,
  KeyID,
  MutationID,
  Seq,
} from "@byearlybird/starling-protocol/ids";
import { absurd, orThrow } from "@studio/utils";

// The relay orders opaque payloads and never reads them. It uses only envelope
// metadata: sequence numbers, device and mutation IDs, schema epochs, formats and key IDs.
// Each space is its own object, and the object does not know who may use it; the Worker decides that.
// The Worker parses client input with `@byearlybird/starling-protocol/sync` first, so the object
// only receives trusted values and never throws over bad requests.

// Bump whenever the schema changes, and add a migration from the previous
// version: a space of any other version fails to open, so existing spaces would be
// unreadable until one exists.
const SCHEMA_VERSION = 1;
// The log holds the entries no segment has replaced yet, and segments tile
// everything before them: the first starts at 0, each starts where the last
// ended, and the log continues from the last one's end. The head and epoch are
// the last entry's, or the last segment's once compaction has replaced every entry.
// Epochs never decrease along the log, so the last one is also the highest.
// `devices` keeps each device's last mutation ID, which compaction would
// otherwise delete with its entries, and the position it last pulled from, which
// decides how far compaction may go. The version lives in a table because
// Durable Objects do not allow `PRAGMA user_version`.
const LOG_TABLE = `CREATE TABLE log (
  seq INTEGER PRIMARY KEY,
  device_id TEXT NOT NULL,
  mutation_id INTEGER NOT NULL,
  epoch INTEGER NOT NULL,
  format INTEGER NOT NULL,
  key_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  UNIQUE (device_id, mutation_id)
) STRICT`;
const COMPACTION_TABLES = [
  `CREATE TABLE devices (
    device_id TEXT PRIMARY KEY,
    last_mutation_id INTEGER NOT NULL,
    cursor INTEGER NOT NULL,
    seen_at INTEGER NOT NULL
  ) STRICT`,
  `CREATE TABLE segments (
    start_seq INTEGER PRIMARY KEY,
    end_seq INTEGER NOT NULL UNIQUE,
    level INTEGER NOT NULL,
    epoch INTEGER NOT NULL,
    format INTEGER NOT NULL,
    key_id TEXT NOT NULL,
    parts INTEGER NOT NULL
  ) STRICT`,
  `CREATE TABLE segment_parts (
    start_seq INTEGER NOT NULL,
    part INTEGER NOT NULL,
    payload TEXT NOT NULL,
    PRIMARY KEY (start_seq, part)
  ) STRICT, WITHOUT ROWID`,
  // Each device's last mutation in a segment, so a device that has not pulled its own entries can still learn they arrived.
  `CREATE TABLE segment_devices (
    start_seq INTEGER NOT NULL,
    device_id TEXT NOT NULL,
    mutation_id INTEGER NOT NULL,
    PRIMARY KEY (start_seq, device_id)
  ) STRICT, WITHOUT ROWID`,
  // At most one job at a time; `uploads` holds its parts until it commits.
  `CREATE TABLE compaction_job (
    id TEXT PRIMARY KEY,
    start_seq INTEGER NOT NULL,
    end_seq INTEGER NOT NULL,
    level INTEGER NOT NULL,
    epoch INTEGER NOT NULL,
    key_id TEXT NOT NULL,
    input TEXT NOT NULL,
    touched_at INTEGER NOT NULL
  ) STRICT`,
  "CREATE TABLE compaction_uploads (part INTEGER PRIMARY KEY, payload TEXT NOT NULL) STRICT",
];
// The space's files: one row per blob of ciphertext the app's bucket holds or
// is receiving, for quotas and for clients to find blobs no record names any more.
// A blob uploading in parts has one multipart upload, so a reservation can
// never hold more than one upload's parts.
const BLOBS_TABLE = `CREATE TABLE blobs (
  blob_id TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  complete INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  upload_id TEXT
) STRICT`;
const SCHEMA = [
  LOG_TABLE,
  ...COMPACTION_TABLES,
  BLOBS_TABLE,
  "CREATE TABLE relay_schema (version INTEGER NOT NULL) STRICT",
  `INSERT INTO relay_schema (version) VALUES (${SCHEMA_VERSION})`,
];
// A pull page stops adding entries once its payloads exceed this many UTF-16
// code units. Bounding pages by count alone let them outgrow workerd's 32 MiB
// limit on RPC results, and every pull from that point on failed.
const PAGE_PAYLOAD_LENGTH = 2 << 20;
const HOUR_MS = 60 * 60 * 1000;
// Incomplete uploads stop counting towards the quota once R2 has aborted them.
const RESERVATION_TTL_MS = 7 * 24 * HOUR_MS;

/**
 * When the relay asks clients to compact. A job folds at least `minEntries`
 * log entries, or `minLength` UTF-16 code units of payload, and at most
 * `maxEntries` or `maxLength`; once `fanout` segments of one level end the
 * compacted range, they merge into one of the next level. Compaction never
 * passes the position of any device that pulled within `retentionMs`, and a
 * job whose client goes quiet for `jobTimeoutMs` is abandoned.
 */
export type CompactionPolicy = {
  minEntries: number;
  minLength: number;
  maxEntries: number;
  maxLength: number;
  fanout: number;
  retentionMs: number;
  jobTimeoutMs: number;
};
export const DEFAULT_COMPACTION_POLICY: CompactionPolicy = {
  minEntries: 1000,
  minLength: 4 << 20,
  maxEntries: 10_000,
  maxLength: 16 << 20,
  fanout: 4,
  retentionMs: 30 * 24 * HOUR_MS,
  jobTimeoutMs: 10 * 60 * 1000,
};

// Rows hold only what the relay wrote after parsing it, so they carry the brands of the values they store.
type LogRow = {
  seq: Seq;
  device_id: DeviceID;
  mutation_id: MutationID;
  epoch: Epoch;
  format: number;
  key_id: KeyID;
  payload: Ciphertext;
};
/** A log row as a pull reads it, without the payloads of the caller's own entries. */
type PulledLogRow = Omit<LogRow, "payload"> & { payload: Ciphertext | null };
type SegmentRow = {
  start_seq: Seq;
  end_seq: Seq;
  level: number;
  epoch: Epoch;
  format: number;
  key_id: KeyID;
  parts: number;
};
// `input` is "log", or the JSON of the segments the job merges; `jobInput` decodes it.
type JobRow = {
  id: JobID;
  start_seq: Seq;
  end_seq: Seq;
  level: number;
  epoch: Epoch;
  key_id: KeyID;
  input: string;
  touched_at: number;
};

const segmentInfo = (row: SegmentRow): SegmentInfo => ({
  start: row.start_seq,
  end: row.end_seq,
  epoch: row.epoch,
  format: row.format,
  keyID: row.key_id,
  parts: row.parts,
});

const storedInput = (input: CompactionInput): string =>
  input.kind === "log" ? "log" : JSON.stringify(input.segments);

/** A job's input. Only `planCompaction` writes the column, so one that fails to decode is a bug. */
function jobInput(row: JobRow): CompactionInput {
  if (row.input === "log") return { kind: "log" };
  const listed: unknown = JSON.parse(row.input);
  if (!Array.isArray(listed)) throw new TypeError(`Compaction job ${row.id} lists no segments`);
  const segments = listed.map((item: unknown) =>
    orThrow(parseSegmentInfo(item), `Compaction job ${row.id}'s input`),
  );
  return { kind: "segments", segments };
}

/** Whether `rows`, the segments in a job's range now, are still the ones it was planned to merge. */
const sameSegments = (rows: SegmentRow[], planned: SegmentInfo[]): boolean =>
  rows.length === planned.length &&
  rows.every((row, i) => {
    const segment = planned[i];
    return (
      segment !== undefined &&
      row.start_seq === segment.start &&
      row.end_seq === segment.end &&
      row.parts === segment.parts
    );
  });

/** Where a pull begins: partway into a segment, in the log's entries, or past the log's end. */
type PullStart =
  | { readonly kind: "segment"; readonly segment: SegmentRow; readonly part: number }
  | { readonly kind: "log" }
  | { readonly kind: "cursor-ahead" };

/**
 * Whether a pull page holding `count` items, whose payloads total `length`
 * UTF-16 code units, has room for one more with `itemLength`. A page always
 * has room for one, so the log can always be read past any item.
 */
function hasRoom(count: number, length: number, itemLength: number, pageSize: number): boolean {
  if (count >= pageSize) return false;
  return count === 0 || length + itemLength <= PAGE_PAYLOAD_LENGTH;
}

/** The position a client reaches by applying `part`: partway through its segment, or at its end. */
function positionAfter(part: SegmentPart): { cursor: Seq; cursorSegment?: SegmentProgress } {
  const applied = part.part + 1;
  if (applied < part.parts)
    return { cursor: part.start, cursorSegment: { end: part.end, applied } };
  return { cursor: part.end };
}

/** A compaction job as planned, before it has an ID and a client. */
type PlannedJob = Omit<JobRow, "id" | "touched_at" | "input"> & { input: CompactionInput };
/** A log entry's metadata, and its payload's length, as a fold plans from it. */
type FoldRow = { seq: Seq; epoch: Epoch; key_id: KeyID; length: number };

/**
 * A merge of `newest`, the space's last segments in order, once there are
 * `fanout` of them at one level, all encrypted with `keyID`, and the last
 * ends within `horizon` at an epoch the client has reached.
 */
function planMerge(
  newest: SegmentRow[],
  {
    policy,
    horizon,
    clientEpoch,
    keyID,
  }: { policy: CompactionPolicy; horizon: Seq; clientEpoch: Epoch; keyID: KeyID },
): PlannedJob | undefined {
  const first = newest[0];
  const last = newest.at(-1);
  if (!first || !last || newest.length !== policy.fanout) return undefined;
  if (!newest.every((segment) => segment.level === first.level && segment.key_id === keyID))
    return undefined;
  if (last.end_seq > horizon || last.epoch > clientEpoch) return undefined;
  return {
    start_seq: first.start_seq,
    end_seq: last.end_seq,
    level: first.level + 1,
    epoch: last.epoch,
    key_id: keyID,
    input: { kind: "segments", segments: newest.map(segmentInfo) },
  };
}

/**
 * A fold of the log's entries from `start`, the end of its segments, into a
 * new segment: `rows` in order, as far as they share `keyID`, stay within the
 * client's epoch and fit `maxLength`, once they reach `minEntries` or `minLength`.
 */
function planFold(
  start: Seq,
  rows: Iterable<FoldRow>,
  { policy, clientEpoch, keyID }: { policy: CompactionPolicy; clientEpoch: Epoch; keyID: KeyID },
): PlannedJob | undefined {
  let end = start;
  let epoch = FIRST_EPOCH;
  let length = 0;
  for (const row of rows) {
    if (row.epoch > clientEpoch || row.key_id !== keyID) break;
    // The first entry always fits, so an entry longer than `maxLength` still compacts.
    if (end > start && length + row.length > policy.maxLength) break;
    end = row.seq;
    epoch = row.epoch;
    length += row.length;
  }
  if (end - start < policy.minEntries && length < policy.minLength) return undefined;
  return { start_seq: start, end_seq: end, level: 0, epoch, key_id: keyID, input: { kind: "log" } };
}

/**
 * A space: one ordered log in a SQLite-backed Durable Object, addressed by the space ID.
 * Push and pull are RPC, taking input already parsed by `parsePush` and
 * `parsePull` from `@byearlybird/starling-protocol/sync`. `fetch` accepts the log's change feed, a WebSocket that is told
 * the new head whenever a push appends. Clients holding the space's key compact
 * the log through `planCompaction`, `readLog`, `readSegment`, `uploadPart` and `commitCompaction`.
 */
// The relay reads no bindings, so it takes whatever env the app's Worker has.
export class SpaceObject extends DurableObject<unknown> {
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // A new object gets the schema; an existing space must be this version.
    ctx.storage.transactionSync(() => {
      const hasSchema =
        this.sql
          .exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'relay_schema'")
          .toArray().length > 0;
      if (!hasSchema) {
        this.createSchema();
        return;
      }
      const { version } = this.sql
        .exec<{ version: number }>("SELECT version FROM relay_schema")
        .one();
      if (version !== SCHEMA_VERSION)
        throw new Error(
          `This space has schema version ${version}; this relay reads version ${SCHEMA_VERSION}`,
        );
    });
  }

  /** When to compact; subclasses, such as a test Worker's, may change it. */
  protected compactionPolicy(): CompactionPolicy {
    return DEFAULT_COMPACTION_POLICY;
  }

  private createSchema() {
    for (const statement of SCHEMA) this.sql.exec(statement);
  }

  /**
   * Deletes the space's whole log, such as when its account's key is replaced
   * and what it encrypted can never be read again. Closes its change feeds; the
   * space is empty afterwards.
   */
  async destroy(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) socket.close(1000, "The space was deleted");
    await this.ctx.storage.deleteAll();
    this.ctx.storage.transactionSync(() => this.createSchema());
  }

  private lastSegment(): SegmentRow | undefined {
    return this.sql
      .exec<SegmentRow>("SELECT * FROM segments ORDER BY start_seq DESC LIMIT 1")
      .toArray()[0];
  }

  private tail(): { seq: Seq; epoch: Epoch } {
    const last = this.sql
      .exec<{ seq: Seq; epoch: Epoch }>("SELECT seq, epoch FROM log ORDER BY seq DESC LIMIT 1")
      .toArray()[0];
    if (last) return last;
    const segment = this.lastSegment();
    return segment
      ? { seq: segment.end_seq, epoch: segment.epoch }
      : { seq: LOG_START, epoch: FIRST_EPOCH };
  }

  /** Where segments end and the log's entries begin. */
  private compactedTo(): Seq {
    return this.lastSegment()?.end_seq ?? LOG_START;
  }

  /**
   * Appends a device's mutations to the log in order. Mutation IDs must increase; IDs the
   * device already pushed are skipped, so retrying a push never duplicates it.
   * Epochs never decrease along the log: a push with a new entry from an
   * earlier epoch than the log has reached appends nothing, and the returned
   * `epoch` tells the client to update.
   */
  async push({ deviceID: device, envelopes }: PushRequest): Promise<PushResult> {
    const result = this.ctx.storage.transactionSync((): PushResult => {
      let { seq: head, epoch } = this.tail();
      let lastMutationID: MutationID | 0 =
        this.sql
          .exec<{ last_mutation_id: MutationID }>(
            "SELECT last_mutation_id FROM devices WHERE device_id = ?",
            device,
          )
          .toArray()[0]?.last_mutation_id ?? 0;
      const fresh = envelopes.filter(({ mutationID }) => mutationID > lastMutationID);
      for (const envelope of fresh) {
        if (envelope.epoch < epoch) return { lastMutationID, head, appended: 0, epoch };
        epoch = envelope.epoch;
      }
      for (const { mutationID, epoch, format, keyID, payload } of fresh) {
        head = nextSeq(head);
        this.sql.exec(
          "INSERT INTO log (seq, device_id, mutation_id, epoch, format, key_id, payload) VALUES (?, ?, ?, ?, ?, ?, ?)",
          head,
          device,
          mutationID,
          epoch,
          format,
          keyID,
          payload,
        );
      }
      if (fresh.length) {
        lastMutationID = fresh.at(-1)!.mutationID;
        // A device that has never pulled counts from the start, so nothing it has not seen compacts away.
        this.sql.exec(
          `INSERT INTO devices (device_id, last_mutation_id, cursor, seen_at) VALUES (?, ?, 0, ?)
           ON CONFLICT (device_id) DO UPDATE SET last_mutation_id = excluded.last_mutation_id`,
          device,
          lastMutationID,
          Date.now(),
        );
      }
      return { lastMutationID, head, appended: fresh.length, epoch };
    });
    if (result.appended) this.announce({ kind: "head", head: result.head });
    return result;
  }

  private announce(message: FeedMessage) {
    const text = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) socket.send(text);
  }

  /** Records where a device pulls from, which bounds compaction; unchanged positions are rewritten only now and then. */
  private see(device: DeviceID, cursor: Seq) {
    const nowMs = Date.now();
    const seen = this.sql
      .exec<{ cursor: number; seen_at: number }>(
        "SELECT cursor, seen_at FROM devices WHERE device_id = ?",
        device,
      )
      .toArray()[0];
    if (!seen) {
      this.sql.exec(
        "INSERT INTO devices (device_id, last_mutation_id, cursor, seen_at) VALUES (?, 0, ?, ?)",
        device,
        cursor,
        nowMs,
      );
    } else if (
      seen.cursor !== cursor ||
      nowMs - seen.seen_at > Math.min(HOUR_MS, this.compactionPolicy().retentionMs / 4)
    ) {
      this.sql.exec(
        "UPDATE devices SET cursor = ?, seen_at = ? WHERE device_id = ?",
        cursor,
        nowMs,
        device,
      );
    }
  }

  /**
   * Returns the log after `after`: segments' parts first, then entries. A
   * position at or inside a segment, which replaced the entries around it, gets
   * that whole segment, since applying a segment over a state that already holds
   * the start of its range gives the same result (docs/decisions/compaction.md). A caller
   * partway through the segment at `after` continues from `segment.applied`; if
   * a merge replaced that segment, it gets the new one from its first part. The
   * caller's own entries come without payloads, since it already holds them.
   */
  async pull({
    deviceID: device,
    after: from,
    segment: progress,
    limit: pageSize,
  }: PullRequest): Promise<PullResult> {
    const { seq: head, epoch } = this.tail();
    if (from > head) return { kind: "cursor-ahead", head };
    const start = this.pullStart(from, progress);
    if (start.kind === "cursor-ahead") return { kind: "cursor-ahead", head };
    this.see(device, from);

    const segments =
      start.kind === "segment"
        ? this.pullSegments(device, start, pageSize)
        : { parts: [], payloadLength: 0, hasMore: false };
    const lastPart = segments.parts.at(-1);
    const position = lastPart ? positionAfter(lastPart) : { cursor: from, cursorSegment: progress };
    const log = segments.hasMore
      ? { entries: [], hasMore: true }
      : this.pullLog(
          device,
          position.cursor,
          segments.parts.length,
          segments.payloadLength,
          pageSize,
        );
    const cursor = log.entries.at(-1)?.seq ?? position.cursor;
    const { cursorSegment } = position;
    return {
      kind: "page",
      page: {
        from,
        ...(progress && { fromSegment: progress }),
        cursor,
        ...(cursorSegment && { cursorSegment }),
        hasMore: log.hasMore,
        epoch,
        entries: [...segments.parts, ...log.entries],
      },
    };
  }

  /**
   * Where a pull from `from` begins: in the segment covering it, from its
   * first part unless `progress` resumes that same segment, or in the log's
   * entries once segments end before it.
   */
  private pullStart(from: Seq, progress: SegmentProgress | undefined): PullStart {
    const segment =
      from < this.compactedTo()
        ? this.sql
            .exec<SegmentRow>(
              "SELECT * FROM segments WHERE start_seq <= ? AND end_seq > ?",
              from,
              from,
            )
            .toArray()[0]
        : undefined;
    // Segments only ever grow, so progress through one that covers nothing here names a position this log never had.
    if (!segment) return progress ? { kind: "cursor-ahead" } : { kind: "log" };
    const resumes =
      progress !== undefined &&
      segment.start_seq === from &&
      segment.end_seq === progress.end &&
      progress.applied < segment.parts;
    return { kind: "segment", segment, part: resumes ? progress.applied : 0 };
  }

  /** Segments' parts from where `first` starts, through the segments after it, as many as a page has room for. */
  private pullSegments(
    device: DeviceID,
    first: Extract<PullStart, { kind: "segment" }>,
    pageSize: number,
  ): { parts: SegmentPart[]; payloadLength: number; hasMore: boolean } {
    const parts: SegmentPart[] = [];
    let payloadLength = 0;
    let segment: SegmentRow | undefined = first.segment;
    let part = first.part;
    while (segment) {
      const { start_seq: start, end_seq: end }: SegmentRow = segment;
      const own = this.sql
        .exec<{ mutation_id: MutationID }>(
          "SELECT mutation_id FROM segment_devices WHERE start_seq = ? AND device_id = ?",
          start,
          device,
        )
        .toArray()[0];
      for (; part < segment.parts; part++) {
        const { payload } = this.sql
          .exec<{ payload: Ciphertext }>(
            "SELECT payload FROM segment_parts WHERE start_seq = ? AND part = ?",
            start,
            part,
          )
          .one();
        if (!hasRoom(parts.length, payloadLength, payload.length, pageSize))
          return { parts, payloadLength, hasMore: true };
        payloadLength += payload.length;
        const item: SegmentPart = {
          kind: "segment",
          start,
          end,
          epoch: segment.epoch,
          format: segment.format,
          keyID: segment.key_id,
          part,
          parts: segment.parts,
          payload,
        };
        parts.push(own ? { ...item, mutationID: own.mutation_id } : item);
      }
      part = 0;
      segment = this.sql
        .exec<SegmentRow>("SELECT * FROM segments WHERE start_seq = ?", end)
        .toArray()[0];
    }
    return { parts, payloadLength, hasMore: false };
  }

  /**
   * Log entries after `after`, as many as a page that already holds `held`
   * items, with `heldLength` of payload, has room for. The caller's own come
   * without payloads, which are never loaded.
   */
  private pullLog(
    device: DeviceID,
    after: Seq,
    held: number,
    heldLength: number,
    pageSize: number,
  ): { entries: (LogEntry | OwnLogEntry)[]; hasMore: boolean } {
    // One extra row tells whether another page follows.
    const rows = this.sql.exec<PulledLogRow>(
      "SELECT seq, device_id, mutation_id, epoch, format, key_id, CASE WHEN device_id = ? THEN NULL ELSE payload END AS payload FROM log WHERE seq > ? ORDER BY seq LIMIT ?",
      device,
      after,
      pageSize - held + 1,
    );
    const entries: (LogEntry | OwnLogEntry)[] = [];
    let payloadLength = heldLength;
    for (const {
      seq,
      device_id: deviceID,
      mutation_id: mutationID,
      epoch,
      format,
      key_id: keyID,
      payload,
    } of rows) {
      const length = payload?.length ?? 0;
      if (!hasRoom(held + entries.length, payloadLength, length, pageSize))
        return { entries, hasMore: true };
      payloadLength += length;
      // The payload column is never null, so only the caller's own entries come without one.
      if (payload === null) {
        entries.push({ kind: "own-entry", seq, deviceID, mutationID });
      } else {
        entries.push({ kind: "entry", seq, deviceID, mutationID, epoch, format, keyID, payload });
      }
    }
    return { entries, hasMore: false };
  }

  /**
   * The furthest position compaction may reach: no device that pulled within
   * the retention period may find its position inside a segment.
   */
  private horizon(head: Seq, nowMs: number): Seq {
    const { cursor } = this.sql
      .exec<{ cursor: Seq | null }>(
        "SELECT min(cursor) AS cursor FROM devices WHERE seen_at >= ?",
        nowMs - this.compactionPolicy().retentionMs,
      )
      .one();
    if (cursor === null || cursor > head) return head;
    return cursor;
  }

  /** The current job, unless its client went quiet; an abandoned job is cleared with its uploads. */
  private activeJob(nowMs: number): JobRow | undefined {
    const job = this.sql.exec<JobRow>("SELECT * FROM compaction_job").toArray()[0];
    if (job && nowMs - job.touched_at < this.compactionPolicy().jobTimeoutMs) return job;
    if (job) this.clearJob();
    return undefined;
  }

  private clearJob() {
    this.sql.exec("DELETE FROM compaction_job");
    this.sql.exec("DELETE FROM compaction_uploads");
  }

  /**
   * Chooses what a client on `epoch`, encrypting with `keyID`, should compact,
   * or null when nothing needs it or another client is already compacting. The
   * newest `fanout` segments merge once they share a level; otherwise enough
   * entries after the last segment fold into a new one.
   */
  async planCompaction({
    epoch: clientEpoch,
    keyID,
  }: PlanRequest): Promise<{ job: CompactionJob | null }> {
    return this.ctx.storage.transactionSync(() => {
      const nowMs = Date.now();
      if (this.activeJob(nowMs)) return { job: null };
      const policy = this.compactionPolicy();
      const horizon = this.horizon(this.tail().seq, nowMs);
      const newest = this.sql
        .exec<SegmentRow>("SELECT * FROM segments ORDER BY start_seq DESC LIMIT ?", policy.fanout)
        .toArray()
        .reverse();
      const start = this.compactedTo();
      // `??` reads the log only when the segments do not merge.
      const planned =
        planMerge(newest, { policy, horizon, clientEpoch, keyID }) ??
        planFold(
          start,
          this.sql.exec<FoldRow>(
            "SELECT seq, epoch, key_id, length(payload) AS length FROM log WHERE seq > ? AND seq <= ? ORDER BY seq LIMIT ?",
            start,
            horizon,
            policy.maxEntries,
          ),
          { policy, clientEpoch, keyID },
        );
      if (!planned) return { job: null };
      const id = newJobID();
      this.sql.exec(
        "INSERT INTO compaction_job (id, start_seq, end_seq, level, epoch, key_id, input, touched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        id,
        planned.start_seq,
        planned.end_seq,
        planned.level,
        planned.epoch,
        planned.key_id,
        storedInput(planned.input),
        nowMs,
      );
      return {
        job: {
          id,
          start: planned.start_seq,
          end: planned.end_seq,
          epoch: planned.epoch,
          keyID: planned.key_id,
          input: planned.input,
        },
      };
    });
  }

  /** Reads entries after `after` up to `end` with every payload, the caller's own included, for compacting them. */
  async readLog({ after, end, limit }: ReadLogRequest): Promise<ReadLogResult> {
    const rows = this.sql.exec<LogRow>(
      "SELECT seq, device_id, mutation_id, epoch, format, key_id, payload FROM log WHERE seq > ? AND seq <= ? ORDER BY seq LIMIT ?",
      after,
      end,
      limit + 1,
    );
    const entries: LogEntry[] = [];
    let pageLength = 0;
    for (const {
      seq,
      device_id: deviceID,
      mutation_id: mutationID,
      epoch,
      format,
      key_id: keyID,
      payload,
    } of rows) {
      pageLength += payload.length;
      if (entries.length === limit || (entries.length && pageLength > PAGE_PAYLOAD_LENGTH))
        return { entries, hasMore: true };
      entries.push({
        kind: "entry",
        seq,
        deviceID,
        mutationID,
        epoch,
        format,
        keyID,
        payload,
      });
    }
    return { entries, hasMore: false };
  }

  /** Reads one part of the segment from `start` to `end`, or `gone` if no such segment or part exists. */
  async readSegment({ start, end, part }: ReadSegmentRequest): Promise<ReadSegmentResult> {
    const row = this.sql
      .exec<{ payload: Ciphertext }>(
        "SELECT payload FROM segment_parts JOIN segments USING (start_seq) WHERE start_seq = ? AND end_seq = ? AND part = ?",
        start,
        end,
        part,
      )
      .toArray()[0];
    return row ? { kind: "ok", payload: row.payload } : { kind: "gone" };
  }

  /** Stores one part of the current job's segment; each upload keeps the job alive. */
  async uploadPart({ jobID, part, payload }: UploadRequest): Promise<JobResult> {
    return this.ctx.storage.transactionSync((): JobResult => {
      const nowMs = Date.now();
      if (this.activeJob(nowMs)?.id !== jobID) return { kind: "gone" };
      this.sql.exec(
        "INSERT OR REPLACE INTO compaction_uploads (part, payload) VALUES (?, ?)",
        part,
        payload,
      );
      this.sql.exec("UPDATE compaction_job SET touched_at = ?", nowMs);
      return { kind: "ok" };
    });
  }

  /**
   * Replaces the job's input with the segment its parts make, if the job is
   * still current and what it replaces is unchanged; otherwise `gone`, and
   * nothing changes. `incomplete` when parts below `parts` are missing.
   */
  async commitCompaction({ jobID, parts, format }: CommitRequest): Promise<CommitResult> {
    return this.ctx.storage.transactionSync((): CommitResult => {
      const job = this.activeJob(Date.now());
      if (job?.id !== jobID) return { kind: "gone" };
      const uploaded = this.sql
        .exec<{ count: number }>(
          "SELECT count(*) AS count FROM compaction_uploads WHERE part < ?",
          parts,
        )
        .one().count;
      if (uploaded !== parts) return { kind: "incomplete" };
      const { start_seq: start, end_seq: end } = job;
      const input = jobInput(job);
      if (!this.inputUnchanged(start, end, input)) {
        this.clearJob();
        return { kind: "gone" };
      }
      const devices = this.removeInput(start, end, input);
      this.sql.exec(
        "INSERT INTO segments (start_seq, end_seq, level, epoch, format, key_id, parts) VALUES (?, ?, ?, ?, ?, ?, ?)",
        start,
        end,
        job.level,
        job.epoch,
        format,
        job.key_id,
        parts,
      );
      this.sql.exec(
        "INSERT INTO segment_parts (start_seq, part, payload) SELECT ?, part, payload FROM compaction_uploads WHERE part < ?",
        start,
        parts,
      );
      for (const { device_id, mutation_id } of devices) {
        this.sql.exec(
          "INSERT INTO segment_devices (start_seq, device_id, mutation_id) VALUES (?, ?, ?)",
          start,
          device_id,
          mutation_id,
        );
      }
      this.clearJob();
      return { kind: "ok" };
    });
  }

  /** Whether what a job from `start` to `end` replaces is still what it was planned from. */
  private inputUnchanged(start: Seq, end: Seq, input: CompactionInput): boolean {
    switch (input.kind) {
      case "log": {
        const { count } = this.sql
          .exec<{ count: number }>(
            "SELECT count(*) AS count FROM log WHERE seq > ? AND seq <= ?",
            start,
            end,
          )
          .one();
        return this.compactedTo() === start && count === end - start;
      }
      case "segments": {
        const current = this.sql
          .exec<SegmentRow>(
            "SELECT * FROM segments WHERE start_seq >= ? AND end_seq <= ? ORDER BY start_seq",
            start,
            end,
          )
          .toArray();
        return sameSegments(current, input.segments);
      }
      default:
        return absurd(input);
    }
  }

  /** Deletes what a job from `start` to `end` replaces, returning each device's last mutation in it. */
  private removeInput(
    start: Seq,
    end: Seq,
    input: CompactionInput,
  ): { device_id: DeviceID; mutation_id: MutationID }[] {
    switch (input.kind) {
      case "log": {
        const devices = this.sql
          .exec<{ device_id: DeviceID; mutation_id: MutationID }>(
            "SELECT device_id, max(mutation_id) AS mutation_id FROM log WHERE seq > ? AND seq <= ? GROUP BY device_id",
            start,
            end,
          )
          .toArray();
        this.sql.exec("DELETE FROM log WHERE seq > ? AND seq <= ?", start, end);
        return devices;
      }
      case "segments": {
        const devices = this.sql
          .exec<{ device_id: DeviceID; mutation_id: MutationID }>(
            "SELECT device_id, max(mutation_id) AS mutation_id FROM segment_devices WHERE start_seq >= ? AND start_seq < ? GROUP BY device_id",
            start,
            end,
          )
          .toArray();
        for (const table of ["segments", "segment_parts", "segment_devices"])
          this.sql.exec(`DELETE FROM ${table} WHERE start_seq >= ? AND start_seq < ?`, start, end);
        return devices;
      }
      default:
        return absurd(input);
    }
  }

  /**
   * Reserves room for a blob of `size` bytes before it uploads. Reserving a
   * blob again with the same size is safe and reports whether it is already
   * stored; a blob larger than `maxBlobBytes`, or one that would take the
   * space's blobs past `quotaBytes`, is refused. Uploads left incomplete stop
   * counting after a week, when the bucket has aborted them, and reserving one
   * again then renews it as a new reservation.
   */
  async reserveBlob({
    blobID,
    size,
    maxBlobBytes,
    quotaBytes,
  }: {
    blobID: BlobID;
    size: number;
    maxBlobBytes: number;
    quotaBytes: number;
  }): Promise<BlobReservation> {
    return this.ctx.storage.transactionSync((): BlobReservation => {
      const nowMs = Date.now();
      const existing = this.sql
        .exec<BlobStateRow & { created_at: number }>(
          "SELECT size, complete, created_at, upload_id FROM blobs WHERE blob_id = ?",
          blobID,
        )
        .toArray()[0];
      if (existing) {
        if (existing.size !== size) return { kind: "conflict" };
        if (existing.complete || existing.created_at > nowMs - RESERVATION_TTL_MS)
          return blobStateOf(existing);
        // An expired reservation no longer counts, so it renews like a new one, within the quota.
      }
      if (size > maxBlobBytes) return { kind: "too-large", limit: maxBlobBytes };
      const { used } = this.sql
        .exec<{ used: number }>(
          "SELECT coalesce(sum(size), 0) AS used FROM blobs WHERE complete = 1 OR created_at > ?",
          nowMs - RESERVATION_TTL_MS,
        )
        .one();
      if (used + size > quotaBytes) return { kind: "over-quota", used, quota: quotaBytes };
      // The bucket has aborted an expired reservation's upload, so a renewal starts afresh.
      this.sql.exec(
        "INSERT INTO blobs (blob_id, size, complete, created_at) VALUES (?, ?, 0, ?) ON CONFLICT (blob_id) DO UPDATE SET created_at = excluded.created_at, upload_id = NULL",
        blobID,
        size,
        nowMs,
      );
      return { kind: "reserved", size };
    });
  }

  /** A blob's state, or undefined when it has no reservation or it expired incomplete. */
  async blob(blobID: BlobID): Promise<BlobState | undefined> {
    const row = this.sql
      .exec<BlobStateRow>(
        "SELECT size, complete, upload_id FROM blobs WHERE blob_id = ? AND (complete = 1 OR created_at > ?)",
        blobID,
        Date.now() - RESERVATION_TTL_MS,
      )
      .toArray()[0];
    return row && blobStateOf(row);
  }

  /**
   * Records the multipart upload of a reserved blob that has none yet, and
   * returns the blob's upload: `uploadID`, or one recorded first, which the
   * caller then uses instead. Returns null when the blob has no reservation.
   */
  async startUpload(blobID: BlobID, uploadID: string): Promise<string | null> {
    return this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        // Renewed with the upload, so the reservation expires no sooner than the bucket aborts it.
        "UPDATE blobs SET upload_id = ?, created_at = ? WHERE blob_id = ? AND complete = 0 AND upload_id IS NULL",
        uploadID,
        Date.now(),
        blobID,
      );
      return (
        this.sql
          .exec<{ upload_id: string | null }>(
            "SELECT upload_id FROM blobs WHERE blob_id = ?",
            blobID,
          )
          .toArray()[0]?.upload_id ?? null
      );
    });
  }

  /** Forgets a blob's multipart upload once the bucket no longer has it, so the next reservation starts another. */
  async endUpload(blobID: BlobID, uploadID: string): Promise<void> {
    this.sql.exec(
      "UPDATE blobs SET upload_id = NULL WHERE blob_id = ? AND upload_id = ?",
      blobID,
      uploadID,
    );
  }

  /**
   * Records that a reserved blob finished uploading `size` bytes, forgetting
   * its multipart upload, which the caller then aborts unless it is the one
   * that completed: another request may have started one while this blob
   * uploaded. A blob deleted meanwhile, or deleted and reserved again with
   * another size, is missing, and the caller deletes what it uploaded.
   */
  async completeBlob(blobID: BlobID, size: number): Promise<CompletedBlob> {
    return this.ctx.storage.transactionSync((): CompletedBlob => {
      const row = this.sql
        .exec<{
          size: number;
          upload_id: string | null;
        }>("SELECT size, upload_id FROM blobs WHERE blob_id = ?", blobID)
        .toArray()[0];
      if (row?.size !== size) return { kind: "missing" };
      this.sql.exec("UPDATE blobs SET complete = 1, upload_id = NULL WHERE blob_id = ?", blobID);
      return { kind: "completed", forgotUpload: row.upload_id };
    });
  }

  /**
   * Forgets a blob, once the app has deleted it from its bucket. Returns the
   * multipart upload it forgot, if any, for the caller to abort.
   */
  async deleteBlob(blobID: BlobID): Promise<string | null> {
    return (
      this.sql
        .exec<{
          upload_id: string | null;
        }>("DELETE FROM blobs WHERE blob_id = ? RETURNING upload_id", blobID)
        .toArray()[0]?.upload_id ?? null
    );
  }

  /** The space's blobs after `after`, in blob ID order, complete or not, and the relay's clock to judge their age by. */
  async listBlobs({ after, limit }: { after: BlobID | null; limit: number }): Promise<BlobPage> {
    const rows = this.sql
      .exec<BlobRow>(
        "SELECT blob_id, size, complete, created_at FROM blobs WHERE blob_id > ? ORDER BY blob_id LIMIT ?",
        after ?? "",
        limit + 1,
      )
      .toArray();
    const blobs = rows.slice(0, limit).map(blobOf);
    return { blobs, cursor: rows.length > limit ? blobs.at(-1)!.blobID : null, now: Date.now() };
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade") !== "websocket")
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    const { 0: client, 1: server } = new WebSocketPair();
    // Hibernatable: the object can leave memory while sockets stay open.
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
}

/**
 * A blob the space stores or awaits, of `size` bytes: `complete` once stored;
 * `reserved` while it has no multipart upload, so it can upload in one request
 * or start one; `multipart` while its one multipart upload is in progress.
 */
export type BlobState =
  | { readonly kind: "complete"; readonly size: number }
  | { readonly kind: "reserved"; readonly size: number }
  | { readonly kind: "multipart"; readonly size: number; readonly uploadID: string };

/** What completing a blob found: no reservation, such as after it was deleted, or the multipart upload it forgot, if any. */
export type CompletedBlob =
  | { readonly kind: "missing" }
  | { readonly kind: "completed"; readonly forgotUpload: string | null };

/** A reservation's outcome: refused for its size, or the blob's state once reserved. */
export type BlobReservation =
  | BlobState
  | { readonly kind: "conflict" }
  | { readonly kind: "too-large"; readonly limit: number }
  | { readonly kind: "over-quota"; readonly used: number; readonly quota: number };

// A completed blob has no upload: completing one clears `upload_id`.
type BlobStateRow = { size: number; complete: number; upload_id: string | null };
function blobStateOf({ size, complete, upload_id: uploadID }: BlobStateRow): BlobState {
  if (complete) return { kind: "complete", size };
  if (uploadID === null) return { kind: "reserved", size };
  return { kind: "multipart", size, uploadID };
}

type BlobRow = { blob_id: BlobID; size: number; complete: number; created_at: number };
const blobOf = ({
  blob_id: blobID,
  size,
  complete,
  created_at: createdAt,
}: BlobRow): StoredBlob => ({ blobID, size, complete: complete === 1, createdAt });
