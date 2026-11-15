import {
  MAX_PUSH_BYTES,
  parsePullPage,
  parsePushResult,
} from "@byearlybird/starling-protocol/sync";
import type { PushRequest } from "@byearlybird/starling-protocol/sync";
import type { DeviceID, Epoch, Label, SpaceID, Version } from "@byearlybird/starling-protocol/ids";
import { absurd, isCount, listeners, orThrow } from "@studio/utils";
import {
  decodePage,
  encodePush,
  oversizedPush,
  planPush,
  recordKey,
  recordTargets,
  SyncUpdateRequiredError,
} from "./sync";
import type { ConfirmedRecord, DecodedRow, RecordTooLargeError, SyncPort } from "./sync";
import type { AccountKey } from "./encryption";
import { abortable } from "./abortable";
import { retryDelayMs } from "./retry";

const POLL_INTERVAL_MS = 5_000;
const DEFAULT_SYNC_TIMEOUT_MS = 15_000;
const MAX_RETRY_DELAY_MS = 60_000;
const PUSH_BATCH = 500;
/**
 * Pushes stay near this much payload; a single larger transaction still goes alone. A sixteenth of
 * the relay's limit, so each request fits its deadline on a slow uplink: a request that cannot is
 * retried whole, and would keep the attempt from ever pulling.
 */
const PUSH_BATCH_BYTES = MAX_PUSH_BYTES / 16;
const PULL_LIMIT = 500;
/**
 * Stale pushes in a row before an attempt gives up and retries later. Each means another device
 * wrote one of the same records first; one person's devices rarely race that often.
 */
const MAX_STALE_PUSHES = 5;

/** Moves sync requests for one of the server's spaces. Results are untrusted: `syncOnce` checks them. */
export interface SyncTransport {
  push(request: PushRequest & { spaceID: SpaceID }, signal: AbortSignal): Promise<unknown>;
  pull(
    request: { spaceID: SpaceID; deviceID: DeviceID; after: Version; limit: number },
    signal: AbortSignal,
  ): Promise<unknown>;
}

type AttemptOptions = {
  spaceID: SpaceID;
  transport: SyncTransport;
  signal: AbortSignal;
  timeoutMs: number;
  accountKey: AccountKey;
};

/** What each step of one attempt works with. `restartDeadline` runs before each request. */
type AttemptContext = {
  node: SyncPort;
  transport: SyncTransport;
  spaceID: SpaceID;
  epoch: Epoch;
  accountKey: AccountKey;
  signal: AbortSignal;
  restartDeadline: () => void;
};

/**
 * What one push did. `done`: nothing was left to send. `pushed`: the relay holds the push;
 * `more` says pending transactions are left. `stale`: another device wrote a record first, so
 * the client pulls and pushes again. `outdated`: the space is on the newer `epoch`.
 */
type PushOutcome =
  | { readonly kind: "done" }
  | { readonly kind: "pushed"; readonly more: boolean }
  | { readonly kind: "stale" }
  | { readonly kind: "outdated"; readonly epoch: Epoch }
  /** The first transaction outgrew what the relay accepts once rebased; nothing was sent. */
  | { readonly kind: "too-large"; readonly error: RecordTooLargeError };

/** Pushes the pending transactions from the first, as many as fit one push. */
async function pushOnce({
  node,
  transport,
  spaceID,
  epoch,
  accountKey,
  signal,
  restartDeadline,
}: AttemptContext): Promise<PushOutcome> {
  // Read for each push: the pull before it may have given the database a new device ID.
  const { deviceID } = await abortable(() => node.getSyncPosition(), signal);
  const pending = await abortable(() => node.readPendingTransactions(PUSH_BATCH), signal);
  if (!pending.length) return { kind: "done" };
  const targets = await abortable(() => recordTargets(pending, accountKey.labelKey), signal);
  const records = await abortable(() => node.readConfirmed(targets), signal);
  const labels = new Map<string, Label>();
  for (const { collection, entityID, label } of targets)
    labels.set(recordKey(collection, entityID), label);
  // Every record the transactions touch was read, so a missing one is a bug.
  const found = <T>(map: Map<string, T>, collection: string, entityID: string): T => {
    const value = map.get(recordKey(collection, entityID));
    if (value === undefined) throw new Error(`Record ${entityID} in ${collection} was not read`);
    return value;
  };
  const batch = planPush(
    pending,
    (collection, entityID): ConfirmedRecord => found(records, collection, entityID),
    PUSH_BATCH_BYTES,
  );
  const tooLarge = oversizedPush(batch.writes);
  if (tooLarge) return { kind: "too-large", error: tooLarge };
  const request = await abortable(
    () =>
      encodePush(
        batch,
        (collection, entityID) => found(labels, collection, entityID),
        { spaceID, deviceID, epoch },
        accountKey,
      ),
    signal,
  );
  // Before sending, so the relay never holds a transaction the database does not know it sent.
  await abortable(() => node.beginPush(request.mutationID), signal);
  restartDeadline();
  const result = orThrow(
    parsePushResult(await abortable(() => transport.push({ spaceID, ...request }, signal), signal)),
    "Invalid sync push response",
  );
  switch (result.kind) {
    case "applied": {
      const more = batch.transactions.length < pending.length || pending.length === PUSH_BATCH;
      return { kind: "pushed", more };
    }
    case "stale":
      return { kind: "stale" };
    case "outdated":
      return { kind: "outdated", epoch: result.epoch };
    default:
      return absurd(result);
  }
}

/**
 * Pulls page by page to the relay's head, then applies everything at once: a record written again
 * during the pull moves to a later page, so applying page by page could show part of a
 * transaction. Throws SyncUpdateRequiredError, applying nothing, once a page holds a record from
 * a newer epoch.
 */
async function pullUntilCaughtUp({
  node,
  transport,
  spaceID,
  epoch,
  accountKey,
  signal,
  restartDeadline,
}: AttemptContext): Promise<void> {
  const { cursor: from, deviceID } = await abortable(() => node.getSyncPosition(), signal);
  const rows = new Map<Label, DecodedRow>();
  let after = from;
  for (;;) {
    restartDeadline();
    const body = await abortable(
      () => transport.pull({ spaceID, deviceID, after, limit: PULL_LIMIT }, signal),
      signal,
    );
    const page = orThrow(parsePullPage(body, { after }), "Invalid sync pull response");
    const decoded = await abortable(() => decodePage(page, { spaceID, epoch }, accountKey), signal);
    if (decoded.kind === "newer-epoch") throw new SyncUpdateRequiredError(epoch, decoded.epoch);
    for (const row of decoded.rows) rows.set(row.label, row);
    after = page.cursor;
    if (page.hasMore) continue;
    signal.throwIfAborted();
    // Once applying starts, drain its atomic commit rather than abandoning it.
    await node.applyPull({
      from,
      cursor: after,
      acknowledged: page.acknowledged,
      rows: [...rows.values()],
    });
    return;
  }
}

/**
 * Pulls, then pushes and pulls until nothing is pending: each push is followed by a pull, which
 * confirms it or, for a stale one, brings what the next push builds on. The pull comes first so
 * that a database behind what the relay holds of its device (`applyPull`) learns so before it
 * pushes, since the relay would take such a push for a retry and write nothing.
 */
async function pullAndPush(context: AttemptContext): Promise<void> {
  await pullUntilCaughtUp(context);
  let tooLarge = false;
  for (let stale = 0; ;) {
    const pushed = await pushOnce(context);
    if (pushed.kind === "done") return;
    await pullUntilCaughtUp(context);
    switch (pushed.kind) {
      case "pushed":
        stale = 0;
        if (pushed.more) continue;
        return;
      case "stale":
        if (++stale >= MAX_STALE_PUSHES)
          throw new Error(`Sync lost ${stale} pushes in a row to other writes; it will try again`);
        continue;
      case "outdated":
        throw new SyncUpdateRequiredError(context.epoch, pushed.epoch);
      // Pulled anyway, so this device still sees other writes; once one may have shrunk the
      // record, push again before giving up.
      case "too-large":
        if (tooLarge) throw pushed.error;
        tooLarge = true;
        continue;
      default:
        return absurd(pushed);
    }
  }
}

/**
 * One sync attempt: binds the database to the space on its first, then pulls the relay's records
 * and pushes pending local transactions until nothing is pending. Throws
 * SyncUpdateRequiredError once the space holds changes from a newer schema epoch.
 */
async function syncOnce(
  node: SyncPort,
  { spaceID, transport, signal: callerSignal, timeoutMs, accountKey }: AttemptOptions,
): Promise<void> {
  const controller = new AbortController();
  const signal = controller.signal;
  const cancel = () => controller.abort(callerSignal.reason);
  if (callerSignal.aborted) cancel();
  else callerSignal.addEventListener("abort", cancel, { once: true });
  // The deadline restarts for each request, so an attempt that keeps making progress is not cut off.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restartDeadline = () => {
    clearTimeout(timer);
    timer = setTimeout(
      () => controller.abort(new DOMException("Sync attempt timed out", "TimeoutError")),
      timeoutMs,
    );
  };
  restartDeadline();
  try {
    const { spaceID: boundSpaceID, epoch } = await abortable(() => node.getSyncPosition(), signal);
    if (boundSpaceID !== spaceID) await abortable(() => node.bindSpace(spaceID), signal);
    await pullAndPush({
      node,
      transport,
      spaceID,
      epoch,
      accountKey,
      signal,
      restartDeadline,
    });
  } finally {
    clearTimeout(timer);
    callerSignal.removeEventListener("abort", cancel);
  }
}

/** What the sync client is doing. Each change is a new object. */
export type SyncStatus =
  /** Not started. */
  | { readonly kind: "stopped" }
  /** An attempt is running; attempts made with `sync()` show this too. */
  | { readonly kind: "syncing" }
  /** Started and caught up. */
  | { readonly kind: "idle" }
  /** Started; the last `failures` attempts in a row failed, and another is scheduled. */
  | { readonly kind: "retrying"; readonly error: unknown; readonly failures: number }
  /** Sync stopped because this client's schema epoch is out of date. Local use continues. */
  | { readonly kind: "update-required"; readonly error: SyncUpdateRequiredError };

type FinalStatus = Extract<SyncStatus, { kind: "update-required" }>;
/** States in which this client never syncs again. */
const isFinal = (status: SyncStatus): status is FinalStatus => status.kind === "update-required";
/**
 * What a failed attempt leads to. `final`: retrying cannot help until the app
 * updates. `retry`: a started client tries again later. `stop`: the attempt was
 * cancelled, or made by a client that is not started, so nothing follows it.
 */
type AttemptFailure =
  | { readonly kind: "final"; readonly status: FinalStatus }
  | { readonly kind: "retry" }
  | { readonly kind: "stop" };

function attemptFailure(
  error: unknown,
  { aborted, started }: { aborted: boolean; started: boolean },
): AttemptFailure {
  if (error instanceof SyncUpdateRequiredError) {
    return { kind: "final", status: { kind: "update-required", error } };
  }
  if (!aborted && started) return { kind: "retry" };
  return { kind: "stop" };
}

/** Syncs one database. Creating it does nothing until `sync` or `start`. */
export interface SyncClient {
  /**
   * Makes one attempt now, even during a retry delay, and settles with its
   * result. Joins an attempt that has not begun yet; during one in progress, it
   * waits for a follow-up attempt, which sends changes made before the call.
   */
  sync(): Promise<void>;
  /**
   * Syncs in the background: now, after each local commit and by polling,
   * retrying failures with backoff. Returns
   * a function that stops and cancels attempts in progress. Throws if already
   * started.
   */
  start(): () => void;
  readonly status: SyncStatus;
  /** Calls back whenever `status` changes. */
  subscribe(callback: () => void): () => void;
}

type SyncClientOptions = {
  /**
   * The server space to sync with. The first attempt binds the database to it;
   * attempts fail if the database already syncs with another space.
   */
  spaceID: SpaceID;
  transport: SyncTransport;
  timeoutMs?: number;
  /** The account's key, which encrypts every payload this client sends and decrypts what it receives. */
  accountKey: AccountKey;
};

/**
 * Background sync. `endTriggers` stops what starts its attempts: commits
 * and polls. A started client that must update has ended them,
 * and stays started until it is stopped.
 */
type Background =
  | { readonly kind: "stopped" }
  | { readonly kind: "started"; readonly endTriggers: () => void };

/** A sync client for a database, or anything else with a `~sync` port and commit notifications. */
export function createSyncClient(
  db: { readonly "~sync": SyncPort; subscribe(callback: () => void): () => void },
  { spaceID, transport, timeoutMs = DEFAULT_SYNC_TIMEOUT_MS, accountKey }: SyncClientOptions,
): SyncClient {
  if (!isCount(timeoutMs, 1) || timeoutMs > 0x7fffffff) {
    throw new RangeError("Sync timeout must be a positive integer within the timer range");
  }
  let status: SyncStatus = { kind: "stopped" };
  const { notify, subscribe } = listeners();
  let background: Background = { kind: "stopped" };
  const setStatus = (next: SyncStatus) => {
    // A new error is news even in the same kind of status.
    const hasError = next.kind === "retrying" || next.kind === "update-required";
    if (next.kind === status.kind && !hasError) return;
    status = next;
    notify();
  };

  // Stopping aborts this and replaces it, so attempts from before a stop neither run nor report.
  let session = new AbortController();
  let failures = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  // Attempts run one at a time; `queued` is the next one, which callers join until it begins.
  let tail: Promise<unknown> = Promise.resolve();
  let queued: { signal: AbortSignal; run: Promise<void> } | undefined;

  async function attempt(signal: AbortSignal): Promise<void> {
    if (isFinal(status)) throw status.error;
    signal.throwIfAborted();
    const report = (next: SyncStatus) => {
      if (!signal.aborted) setStatus(next);
    };
    report({ kind: "syncing" });
    try {
      await syncOnce(db["~sync"], { spaceID, transport, signal, timeoutMs, accountKey });
      failures = 0;
      clearTimeout(retryTimer);
      retryTimer = undefined;
      report(background.kind === "started" ? { kind: "idle" } : { kind: "stopped" });
    } catch (error) {
      const failure = attemptFailure(error, {
        aborted: signal.aborted,
        started: background.kind === "started",
      });
      switch (failure.kind) {
        case "final":
          // This client cannot sync again: only a newer build of the app can.
          report(failure.status);
          if (background.kind === "started") background.endTriggers();
          break;
        case "retry": {
          if (failures === 0) console.warn("Sync failed; will retry", error);
          report({ kind: "retrying", error, failures: failures + 1 });
          const delayMs = retryDelayMs(failures, {
            baseMs: POLL_INTERVAL_MS,
            maxMs: MAX_RETRY_DELAY_MS,
          });
          failures++;
          clearTimeout(retryTimer);
          retryTimer = setTimeout(() => {
            retryTimer = undefined;
            syncInBackground();
          }, delayMs);
          break;
        }
        case "stop":
          report({ kind: "stopped" });
          break;
        default:
          return absurd(failure);
      }
      throw error;
    }
  }

  function enqueue(): Promise<void> {
    const { signal } = session;
    if (queued?.signal === signal) return queued.run;
    const run = tail.then(() => {
      if (queued?.run === run) queued = undefined;
      return attempt(signal);
    });
    queued = { signal, run };
    tail = run.catch(() => {});
    return run;
  }

  // Commits and polls respect a scheduled retry; failures land in `status`.
  function syncInBackground(): void {
    if (background.kind !== "started" || retryTimer !== undefined || isFinal(status)) return;
    enqueue().catch(() => {});
  }

  /** Syncs after commits and polls. Returns a function that ends them. */
  function startTriggers(): () => void {
    const unsubscribe = db.subscribe(syncInBackground);
    const timer = setInterval(syncInBackground, POLL_INTERVAL_MS);
    let ended = false;
    return () => {
      // Ended once it must update, and again when stopped.
      if (ended) return;
      ended = true;
      clearInterval(timer);
      clearTimeout(retryTimer);
      retryTimer = undefined;
      unsubscribe();
    };
  }

  function start(): () => void {
    if (background.kind !== "stopped") throw new Error("Sync is already running");
    // This client cannot sync again: only a newer build of the app can.
    if (isFinal(status)) return () => {};
    const { signal } = session;
    const endTriggers = startTriggers();
    background = { kind: "started", endTriggers };
    syncInBackground();

    return () => {
      if (signal !== session.signal) return;
      session.abort();
      session = new AbortController();
      endTriggers();
      background = { kind: "stopped" };
      if (!isFinal(status)) setStatus({ kind: "stopped" });
    };
  }

  return {
    sync: enqueue,
    start,
    get status() {
      return status;
    },
    subscribe,
  };
}
