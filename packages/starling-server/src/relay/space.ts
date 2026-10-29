import { DurableObject } from "cloudflare:workers";
import type {
  FeedMessage,
  LogEntry,
  OwnLogEntry,
  PullRequest,
  PullResult,
  PushRequest,
  PushResult,
} from "@byearlybird/starling-protocol/sync";
import { FIRST_EPOCH, LOG_START, nextSeq } from "@byearlybird/starling-protocol/ids";
import type {
  Ciphertext,
  DeviceID,
  Epoch,
  KeyID,
  MutationID,
  Seq,
} from "@byearlybird/starling-protocol/ids";

// The relay orders opaque payloads and never reads them. It uses only envelope
// metadata: sequence numbers, device and mutation IDs, schema epochs, formats and key IDs.
// Each space is its own object, and the object does not know who may use it; the Worker decides that.
// The Worker parses client input with `@byearlybird/starling-protocol/sync` first, so the object
// only receives trusted values and never throws over bad requests.

// Bump whenever the schema changes, and add a migration from the previous
// version: a space of any other version fails to open, so existing spaces would be
// unreadable until one exists.
const SCHEMA_VERSION = 2;
// The head and epoch are the last entry's. Epochs never decrease along the
// log, so the last one is also the highest. The version lives in a table
// because Durable Objects do not allow `PRAGMA user_version`.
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
// Spaces made before Starling dropped files also hold a `blobs` table, which
// nothing reads, so it needs no new version.
const SCHEMA = [
  LOG_TABLE,
  "CREATE TABLE relay_schema (version INTEGER NOT NULL) STRICT",
  `INSERT INTO relay_schema (version) VALUES (${SCHEMA_VERSION})`,
];
// Version 1 held compaction's tables. A space that compacted lost the entries
// its segments replaced, so it cannot become version 2; one that never did
// keeps its whole log and only drops the tables.
const COMPACTION_TABLES = [
  "devices",
  "segments",
  "segment_parts",
  "segment_devices",
  "compaction_job",
  "compaction_uploads",
];
// A pull page stops adding entries once its payloads exceed this many UTF-16
// code units. Bounding pages by count alone let them outgrow workerd's 32 MiB
// limit on RPC results, and every pull from that point on failed.
const PAGE_PAYLOAD_LENGTH = 2 << 20;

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

/** A log row as a pull sends it. */
const logEntry = (row: LogRow): LogEntry => ({
  kind: "entry",
  seq: row.seq,
  deviceID: row.device_id,
  mutationID: row.mutation_id,
  epoch: row.epoch,
  format: row.format,
  keyID: row.key_id,
  payload: row.payload,
});
/**
 * Whether a pull page holding `count` entries, whose payloads total `length`
 * UTF-16 code units, has room for one more with `itemLength`. A page always
 * has room for one, so the log can always be read past any entry.
 */
function hasRoom(count: number, length: number, itemLength: number, pageSize: number): boolean {
  if (count >= pageSize) return false;
  return count === 0 || length + itemLength <= PAGE_PAYLOAD_LENGTH;
}

/**
 * A space: one ordered log in a SQLite-backed Durable Object, addressed by the space ID.
 * Push and pull are RPC, taking input already parsed by `parsePush` and
 * `parsePull` from `@byearlybird/starling-protocol/sync`. `fetch` accepts the log's change feed, a WebSocket that is told
 * the new head whenever a push appends.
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
      if (version === 1) {
        this.migrateFromCompaction();
        return;
      }
      if (version !== SCHEMA_VERSION)
        throw new Error(
          `This space has schema version ${version}; this relay reads version ${SCHEMA_VERSION}`,
        );
    });
  }

  private createSchema() {
    for (const statement of SCHEMA) this.sql.exec(statement);
  }

  private migrateFromCompaction() {
    const { count } = this.sql
      .exec<{ count: number }>("SELECT count(*) AS count FROM segments")
      .one();
    if (count > 0)
      throw new Error(
        `This space holds ${count} compacted segments, which this relay no longer reads; delete the space and sync again from a device`,
      );
    for (const table of COMPACTION_TABLES) this.sql.exec(`DROP TABLE ${table}`);
    this.sql.exec("UPDATE relay_schema SET version = ?", SCHEMA_VERSION);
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

  private tail(): { seq: Seq; epoch: Epoch } {
    const last = this.sql
      .exec<{ seq: Seq; epoch: Epoch }>("SELECT seq, epoch FROM log ORDER BY seq DESC LIMIT 1")
      .toArray()[0];
    return last ?? { seq: LOG_START, epoch: FIRST_EPOCH };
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
          .exec<{ mutation_id: MutationID | null }>(
            "SELECT max(mutation_id) AS mutation_id FROM log WHERE device_id = ?",
            device,
          )
          .one().mutation_id ?? 0;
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
      lastMutationID = fresh.at(-1)?.mutationID ?? lastMutationID;
      return { lastMutationID, head, appended: fresh.length, epoch };
    });
    if (result.appended) this.announce({ kind: "head", head: result.head });
    return result;
  }

  private announce(message: FeedMessage) {
    const text = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) socket.send(text);
  }

  /**
   * Returns the log's entries after `after`, as many as fit a page. The
   * caller's own entries come without payloads, since it already holds them.
   */
  async pull({ deviceID: device, after: from, limit: pageSize }: PullRequest): Promise<PullResult> {
    const { seq: head, epoch } = this.tail();
    if (from > head) return { kind: "cursor-ahead", head };
    const { entries, hasMore } = this.pullLog(device, from, pageSize);
    const cursor = entries.at(-1)?.seq ?? from;
    return { kind: "page", page: { from, cursor, hasMore, epoch, entries } };
  }

  /**
   * Log entries after `after`, as many as a page has room for. The caller's
   * own come without payloads, which are never loaded.
   */
  private pullLog(
    device: DeviceID,
    after: Seq,
    pageSize: number,
  ): { entries: (LogEntry | OwnLogEntry)[]; hasMore: boolean } {
    // One extra row tells whether another page follows.
    const rows = this.sql.exec<PulledLogRow>(
      "SELECT seq, device_id, mutation_id, epoch, format, key_id, CASE WHEN device_id = ? THEN NULL ELSE payload END AS payload FROM log WHERE seq > ? ORDER BY seq LIMIT ?",
      device,
      after,
      pageSize + 1,
    );
    const entries: (LogEntry | OwnLogEntry)[] = [];
    let payloadLength = 0;
    for (const row of rows) {
      const length = row.payload?.length ?? 0;
      if (!hasRoom(entries.length, payloadLength, length, pageSize))
        return { entries, hasMore: true };
      payloadLength += length;
      // The payload column is never null, so only the caller's own entries come without one.
      entries.push(
        row.payload === null
          ? {
              kind: "own-entry",
              seq: row.seq,
              deviceID: row.device_id,
              mutationID: row.mutation_id,
            }
          : logEntry({ ...row, payload: row.payload }),
      );
    }
    return { entries, hasMore: false };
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
