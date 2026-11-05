import { DurableObject } from "cloudflare:workers";
import type {
  FeedMessage,
  PullRequest,
  PullResult,
  PushRequest,
  PushResult,
  StoredRecord,
} from "@byearlybird/starling-protocol/sync";
import { FIRST_EPOCH, nextVersion, UNWRITTEN } from "@byearlybird/starling-protocol/ids";
import type { DeviceID, Epoch, MutationID, Version } from "@byearlybird/starling-protocol/ids";

// The relay keeps each record's latest encrypted value (docs/decisions/record-store.md) and never
// reads it. It uses only envelope metadata: record labels and versions, device and mutation IDs,
// schema epochs, formats and key IDs. Each space is its own object, and the object does not know
// who may use it; the Worker decides that. The Worker parses client input with
// `@byearlybird/starling-protocol/sync` first, so the object only receives trusted values and
// never throws over bad requests.

// Bump whenever the schema changes, and decide what a space of the previous version becomes: a
// space of any version this relay does not know fails to open.
const SCHEMA_VERSION = 4;
// One row per record, holding its latest write. Versions count writes across the space, so the
// highest is the head, and the latest write's epoch is the space's: a push from an earlier epoch
// is refused, so epochs never decrease along versions. `devices` holds each device's last
// mutation ID the relay applied, so a retried push writes nothing. The schema version lives in a
// table because Durable Objects do not allow `PRAGMA user_version`.
const SCHEMA = [
  `CREATE TABLE records (
    label TEXT PRIMARY KEY,
    version INTEGER NOT NULL UNIQUE,
    device_id TEXT NOT NULL,
    mutation_id INTEGER NOT NULL,
    epoch INTEGER NOT NULL,
    format INTEGER NOT NULL,
    key_id TEXT NOT NULL,
    payload TEXT NOT NULL
  ) STRICT`,
  "CREATE TABLE devices (device_id TEXT PRIMARY KEY, mutation_id INTEGER NOT NULL) STRICT, WITHOUT ROWID",
  "CREATE TABLE relay_schema (version INTEGER NOT NULL) STRICT",
  `INSERT INTO relay_schema (version) VALUES (${SCHEMA_VERSION})`,
];
// A pull page stops adding records once their payloads exceed this many UTF-16
// code units. Bounding pages by count alone let them outgrow workerd's 32 MiB
// limit on RPC results, and every pull from that point on failed.
const PAGE_PAYLOAD_LENGTH = 2 << 20;

/**
 * Whether a pull page holding `count` records, whose payloads total `length`
 * UTF-16 code units, has room for one more with `itemLength`. A page always
 * has room for one, so a space can always be read past any record.
 */
function hasRoom(count: number, length: number, itemLength: number, pageSize: number): boolean {
  if (count >= pageSize) return false;
  return count === 0 || length + itemLength <= PAGE_PAYLOAD_LENGTH;
}

/**
 * A space: its records in a SQLite-backed Durable Object, addressed by the space ID.
 * Push and pull are RPC, taking input already parsed by `parsePush` and
 * `parsePull` from `@byearlybird/starling-protocol/sync`. `fetch` accepts the space's change feed, a WebSocket that is told
 * the new head whenever a push writes.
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
      // Versions 1 and 2 held the log, and 3 the log beside a record store no client wrote to
      // yet. No client reads the log any more, so such a space starts empty, as each app's
      // storage file does (docs/decisions/record-store.md).
      if (version < SCHEMA_VERSION) {
        this.dropTables();
        this.createSchema();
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

  /** Drops every table the relay made, leaving the ones SQLite and Durable Objects keep for themselves. */
  private dropTables() {
    const tables = this.sql
      .exec<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'",
      )
      .toArray();
    for (const { name } of tables) this.sql.exec(`DROP TABLE "${name}"`);
  }

  /**
   * Deletes the space's records, such as when its account's key is replaced
   * and what it encrypted can never be read again. Closes its change feeds; the
   * space is empty afterwards.
   */
  async destroy(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) socket.close(1000, "The space was deleted");
    await this.ctx.storage.deleteAll();
    this.ctx.storage.transactionSync(() => this.createSchema());
  }

  /** The latest write's version and epoch: the space's head and epoch. */
  private tail(): { version: Version; epoch: Epoch } {
    const last = this.sql
      .exec<{
        version: Version;
        epoch: Epoch;
      }>("SELECT version, epoch FROM records ORDER BY version DESC LIMIT 1")
      .toArray()[0];
    return last ?? { version: UNWRITTEN, epoch: FIRST_EPOCH };
  }

  private lastMutation(device: DeviceID): MutationID | 0 {
    const row = this.sql
      .exec<{
        mutation_id: MutationID;
      }>("SELECT mutation_id FROM devices WHERE device_id = ?", device)
      .toArray()[0];
    return row?.mutation_id ?? 0;
  }

  /**
   * Applies a push's records together, or none of them. A push ending at a mutation ID the device
   * already pushed is a retry, which writes nothing. One from an earlier epoch than the space's is
   * refused, and so is one naming a record that has moved past its base. Writes take consecutive
   * versions after the head; checks only had to hold.
   */
  async push({ deviceID: device, mutationID, epoch, records }: PushRequest): Promise<PushResult> {
    let wrote = false;
    const result = this.ctx.storage.transactionSync((): PushResult => {
      const tail = this.tail();
      if (mutationID <= this.lastMutation(device)) return { kind: "applied", head: tail.version };
      if (epoch < tail.epoch) return { kind: "outdated", epoch: tail.epoch };
      for (const { label, base } of records) {
        const current = this.sql
          .exec<{ version: Version }>("SELECT version FROM records WHERE label = ?", label)
          .toArray()[0];
        if ((current?.version ?? UNWRITTEN) !== base) return { kind: "stale" };
      }
      let head = tail.version;
      for (const record of records) {
        if (record.kind === "check") continue;
        head = nextVersion(head);
        this.sql.exec(
          "INSERT OR REPLACE INTO records (label, version, device_id, mutation_id, epoch, format, key_id, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          record.label,
          head,
          device,
          mutationID,
          epoch,
          record.format,
          record.keyID,
          record.payload,
        );
        wrote = true;
      }
      this.sql.exec(
        "INSERT OR REPLACE INTO devices (device_id, mutation_id) VALUES (?, ?)",
        device,
        mutationID,
      );
      return { kind: "applied", head };
    });
    if (wrote && result.kind === "applied") this.announce({ kind: "head", head: result.head });
    return result;
  }

  private announce(message: FeedMessage) {
    const text = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) socket.send(text);
  }

  /**
   * The records written after `after`, in version order, as many as fit a page, with the device's
   * last applied mutation ID read at the same moment.
   */
  async pull({ deviceID: device, after, limit }: PullRequest): Promise<PullResult> {
    const { version: head, epoch } = this.tail();
    if (after > head) return { kind: "cursor-ahead", head };
    // One extra row tells whether another page follows.
    // Rows hold only what the relay wrote after parsing it, so they carry the brands of the values they store.
    const rows = this.sql.exec<StoredRecord>(
      "SELECT label, version, device_id AS deviceID, mutation_id AS mutationID, epoch, format, key_id AS keyID, payload FROM records WHERE version > ? ORDER BY version LIMIT ?",
      after,
      limit + 1,
    );
    const records: StoredRecord[] = [];
    let payloadLength = 0;
    let hasMore = false;
    for (const row of rows) {
      if (!hasRoom(records.length, payloadLength, row.payload.length, limit)) {
        hasMore = true;
        break;
      }
      payloadLength += row.payload.length;
      records.push(row);
    }
    const cursor = records.at(-1)?.version ?? after;
    const acknowledged = this.lastMutation(device);
    return { kind: "page", page: { from: after, cursor, hasMore, epoch, acknowledged, records } };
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
