import {
  MAX_PUSH_BYTES,
  parsePullPage,
  parsePushResult,
} from "@byearlybird/starling-protocol/sync";
import type { FeedMessage, PushRequest } from "@byearlybird/starling-protocol/sync";
import type { DeviceID, Epoch, Label, SpaceID, Version } from "@byearlybird/starling-protocol/ids";
import { absurd, isCount, listeners, orThrow } from "@studio/utils";
import {
  decodePage,
  encodePush,
  oversizedPush,
  planPush,
  recordKey,
  recordTargets,
  sendablePending,
  SyncUpdateRequiredError,
} from "./sync";
import type { ConfirmedRecord, DecodedRow, RecordTooLargeError, SyncPort } from "./sync";
import type { AccountKey } from "./encryption";
import { abortable } from "./abortable";
import { retryDelayMs } from "./retry";
import { electLeader } from "./leader";
import type { LockManagerLike } from "./leader";

const POLL_INTERVAL_MS = 5_000;
/** While the change feed is connected, polling only guards against missed signals. */
const CONNECTED_POLL_EVERY = 12;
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
  /**
   * Calls `onMessage` when the server announces new writes to the space, and
   * reports whether the feed is connected.
   * Returns a function that disconnects. Without it, background sync only polls.
   */
  events?(
    spaceID: SpaceID,
    onMessage: (message: FeedMessage) => void,
    onConnection: (connected: boolean) => void,
  ): () => void;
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
  deviceID: DeviceID;
  epoch: Epoch;
  accountKey: AccountKey;
  signal: AbortSignal;
  restartDeadline: () => void;
};

/**
 * What one push did. `done`: nothing was left to send, short of changes from the newer
 * `requiredEpoch`. `pushed`: the relay holds the push; `more` says pending transactions are
 * left. `stale`: another device wrote a record first, or another handle moved the outbox on, so
 * the client pulls and pushes again. `outdated`: the space is on the newer `epoch`.
 */
type PushOutcome =
  | { readonly kind: "done"; readonly requiredEpoch?: Epoch }
  | { readonly kind: "pushed"; readonly more: boolean; readonly requiredEpoch?: Epoch }
  | { readonly kind: "stale" }
  | { readonly kind: "outdated"; readonly epoch: Epoch }
  /** The first transaction outgrew what the relay accepts once rebased; nothing was sent. */
  | { readonly kind: "too-large"; readonly error: RecordTooLargeError };

/** Pushes the pending transactions from the first, as many as fit one push. */
async function pushOnce({
  node,
  transport,
  spaceID,
  deviceID,
  epoch,
  accountKey,
  signal,
  restartDeadline,
}: AttemptContext): Promise<PushOutcome> {
  const read = await abortable(() => node.readPendingTransactions(PUSH_BATCH), signal);
  const { pending, requiredEpoch } = sendablePending(read, epoch);
  const first = pending[0];
  if (!first)
    return requiredEpoch === undefined ? { kind: "done" } : { kind: "done", requiredEpoch };
  const targets = await abortable(() => recordTargets(pending, accountKey.labelKey), signal);
  const { records, firstPending } = await abortable(() => node.readConfirmed(targets), signal);
  if (firstPending !== first.mutationID) return { kind: "stale" };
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
  restartDeadline();
  const result = orThrow(
    parsePushResult(await abortable(() => transport.push({ spaceID, ...request }, signal), signal)),
    "Invalid sync push response",
  );
  switch (result.kind) {
    case "applied": {
      const more = batch.transactions.length < pending.length || read.length === PUSH_BATCH;
      return requiredEpoch === undefined
        ? { kind: "pushed", more }
        : { kind: "pushed", more, requiredEpoch };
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
  deviceID,
  epoch,
  accountKey,
  signal,
  restartDeadline,
}: AttemptContext): Promise<void> {
  const { cursor: from } = await abortable(() => node.getSyncPosition(), signal);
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
 * Pushes and pulls until nothing is pending: each push is followed by a pull, which confirms
 * it or, for a stale one, brings what the next push builds on.
 */
async function pushAndPull(context: AttemptContext): Promise<void> {
  let tooLarge = false;
  for (let stale = 0; ;) {
    const pushed = await pushOnce(context);
    await pullUntilCaughtUp(context);
    switch (pushed.kind) {
      case "done":
        if (pushed.requiredEpoch !== undefined)
          throw new SyncUpdateRequiredError(context.epoch, pushed.requiredEpoch);
        return;
      case "pushed":
        stale = 0;
        if (pushed.more) continue;
        if (pushed.requiredEpoch !== undefined)
          throw new SyncUpdateRequiredError(context.epoch, pushed.requiredEpoch);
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
 * One sync attempt: binds the database to the space on its first, then pushes pending local
 * transactions and pulls the relay's records until nothing is pending. Throws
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
    const {
      spaceID: boundSpaceID,
      deviceID,
      epoch,
    } = await abortable(() => node.getSyncPosition(), signal);
    if (boundSpaceID !== spaceID) await abortable(() => node.bindSpace(spaceID), signal);
    await pushAndPull({
      node,
      transport,
      spaceID,
      deviceID,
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
  /** Started; the last attempt failed and another is scheduled. */
  | { readonly kind: "retrying"; readonly error: unknown }
  /** Sync stopped because this client's schema epoch is out of date. Local use continues. */
  | { readonly kind: "update-required"; readonly error: SyncUpdateRequiredError };

type FinalStatus = Extract<SyncStatus, { kind: "update-required" }>;
/** States in which this client never syncs again. */
const isFinal = (status: SyncStatus): status is FinalStatus => status.kind === "update-required";
/**
 * What a failed attempt leads to. `final`: retrying cannot help until the app
 * updates. `retry`: the leader tries again later. `stop`: the attempt was
 * cancelled, or made by a client that does not lead, so nothing follows it.
 */
type AttemptFailure =
  | { readonly kind: "final"; readonly status: FinalStatus }
  | { readonly kind: "retry" }
  | { readonly kind: "stop" };

function attemptFailure(
  error: unknown,
  { aborted, leading }: { aborted: boolean; leading: boolean },
): AttemptFailure {
  if (error instanceof SyncUpdateRequiredError) {
    return { kind: "final", status: { kind: "update-required", error } };
  }
  if (!aborted && leading) return { kind: "retry" };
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
   * Syncs in the background, or follows the client that does: of all started
   * clients on one shared storage, such as tabs of one browser, one leads. The
   * leader syncs now, after each local commit from any of them, when the
   * transport announces changes, and by polling, retrying failures with backoff.
   * Returns a function that stops, cancels attempts in progress and hands
   * leadership on. Throws if already started.
   */
  start(): () => void;
  /** The status of the leading client, which followers share. */
  readonly status: SyncStatus;
  /** Whether this client is the one syncing in the background. */
  readonly leader: boolean;
  /** Calls back whenever `status` or `leader` changes. */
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
  /**
   * Elects the leader among clients on one shared storage. The browser's lock
   * manager by default; false, or a storage without a shared name, makes every
   * started client lead.
   */
  locks?: LockManagerLike | false;
};

/**
 * This client's part in background sync. A started client follows, waiting for
 * the lock or after resigning, until it leads. `resign` gives up leading, or
 * waiting to lead, once this client cannot sync. `share` tells followers the
 * leader's status, when other clients share the storage.
 */
type Role =
  | { readonly kind: "stopped" }
  | {
      readonly kind: "following" | "leading";
      readonly resign: () => void;
      readonly share?: (status: SyncStatus) => void;
    };

/** A sync client for a database, or anything else with a `~sync` port and commit notifications. */
export function createSyncClient(
  db: { readonly "~sync": SyncPort; subscribe(callback: () => void): () => void },
  { spaceID, transport, timeoutMs = DEFAULT_SYNC_TIMEOUT_MS, accountKey, locks }: SyncClientOptions,
): SyncClient {
  if (!isCount(timeoutMs, 1) || timeoutMs > 0x7fffffff) {
    throw new RangeError("Sync timeout must be a positive integer within the timer range");
  }
  let status: SyncStatus = { kind: "stopped" };
  const { notify, subscribe } = listeners();
  let role: Role = { kind: "stopped" };
  const resign = () => {
    if (role.kind !== "stopped") role.resign();
  };
  const setStatus = (next: SyncStatus) => {
    // A new error is news even in the same kind of status.
    const hasError = next.kind === "retrying" || next.kind === "update-required";
    if (next.kind === status.kind && !hasError) return;
    status = next;
    if (role.kind === "leading") role.share?.(next);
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
    // A follower's status is the leader's, so its own attempts do not report.
    const report = (next: SyncStatus) => {
      if (!signal.aborted && role.kind !== "following") setStatus(next);
    };
    report({ kind: "syncing" });
    try {
      await syncOnce(db["~sync"], { spaceID, transport, signal, timeoutMs, accountKey });
      failures = 0;
      clearTimeout(retryTimer);
      retryTimer = undefined;
      report(role.kind === "leading" ? { kind: "idle" } : { kind: "stopped" });
    } catch (error) {
      const failure = attemptFailure(error, {
        aborted: signal.aborted,
        leading: role.kind === "leading",
      });
      switch (failure.kind) {
        case "final":
          // Stop syncing and let another client lead, which may be on newer code.
          if (!signal.aborted) setStatus(failure.status);
          resign();
          break;
        case "retry": {
          if (failures === 0) console.warn("Sync failed; will retry", error);
          report({ kind: "retrying", error });
          const delayMs = retryDelayMs(failures, {
            baseMs: POLL_INTERVAL_MS,
            maxMs: MAX_RETRY_DELAY_MS,
          });
          failures++;
          clearTimeout(retryTimer);
          retryTimer = setTimeout(() => {
            retryTimer = undefined;
            background();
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

  // Commits, announcements and polls respect a scheduled retry; failures land in `status`.
  function background(): void {
    if (role.kind !== "leading" || retryTimer !== undefined || isFinal(status)) return;
    enqueue().catch(() => {});
  }

  /** Turns a started client into the leader. Returns a function that makes it follow again. */
  function lead(): () => void {
    if (role.kind === "stopped") throw new Error("Only a started client can lead");
    role = { ...role, kind: "leading" };
    notify();
    const unsubscribe = db.subscribe(background);
    let connected = false;
    let ticks = 0;
    const disconnect =
      transport.events?.(
        spaceID,
        background,
        // A reconnecting feed may have missed announcements, so catch up.
        (value) => {
          connected = value;
          if (value) background();
        },
      ) ?? (() => {});
    const timer = setInterval(() => {
      ticks++;
      if (!connected || ticks % CONNECTED_POLL_EVERY === 0) background();
    }, POLL_INTERVAL_MS);
    background();
    return () => {
      if (role.kind === "leading") role = { ...role, kind: "following" };
      clearInterval(timer);
      clearTimeout(retryTimer);
      retryTimer = undefined;
      unsubscribe();
      disconnect();
      notify();
    };
  }

  function start(): () => void {
    if (role.kind !== "stopped") throw new Error("Sync is already running");
    // This client cannot sync again until the app reloads with newer code.
    if (isFinal(status)) return () => {};
    const { signal } = session;
    const name = db["~sync"].sharedName;
    const lockManager =
      locks === false
        ? undefined
        : (locks ?? (globalThis.navigator as { locks?: LockManagerLike } | undefined)?.locks);
    let end: () => void;
    if (name === undefined || !lockManager) {
      role = {
        kind: "following",
        resign: () => {
          if (role.kind === "leading") stopLeading();
        },
      };
      const stopLeading = lead();
      end = resign;
    } else {
      const election = electLeader({
        name,
        lockManager,
        signal,
        epoch: db["~sync"].getSyncPosition().then(({ epoch }) => epoch),
        status: () => status,
        onLead: lead,
        onStatus: setStatus,
      });
      role = { kind: "following", resign: election.resign, share: election.share };
      end = election.stop;
    }

    return () => {
      if (signal !== session.signal) return;
      session.abort();
      session = new AbortController();
      end();
      role = { kind: "stopped" };
      if (!isFinal(status)) setStatus({ kind: "stopped" });
    };
  }

  return {
    sync: enqueue,
    start,
    get status() {
      return status;
    },
    get leader() {
      return role.kind === "leading";
    },
    subscribe,
  };
}
