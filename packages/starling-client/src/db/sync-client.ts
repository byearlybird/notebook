import {
  parsePullResponse,
  parsePushResponse,
  MAX_PAYLOAD_BYTES,
} from "@byearlybird/starling-protocol/sync";
import type { FeedMessage, SegmentProgress } from "@byearlybird/starling-protocol/sync";
import type { DeviceID, Epoch, MutationID, Seq, SpaceID } from "@byearlybird/starling-protocol/ids";
import { absurd, orThrow } from "@studio/utils";
import { decodePull, encodePending, sendablePending, SyncUpdateRequiredError } from "./sync";
import type { MutationEnvelope, PullResponse, SyncPort } from "./sync";
import type { AccountKey } from "./encryption";
import { abortable } from "./abortable";
import { retryDelayMs } from "./retry";
import { compactOnce } from "./compaction";
import type { CompactionTransport } from "./compaction";
import { electLeader } from "./leader";
import type { LockManagerLike } from "./leader";

const POLL_INTERVAL_MS = 5_000;
/** While the change feed is connected, polling only guards against missed signals. */
const CONNECTED_POLL_EVERY = 12;
const DEFAULT_SYNC_TIMEOUT_MS = 15_000;
const MAX_RETRY_DELAY_MS = 60_000;
const PUSH_BATCH = 500;
/**
 * Request bodies stay near this size; a single larger transaction still goes alone. One payload's
 * worth, so each request fits its deadline on a slow uplink: a request that cannot is retried
 * whole, and would keep the attempt from ever pulling.
 */
const PUSH_BATCH_BYTES = MAX_PAYLOAD_BYTES;
const PULL_LIMIT = 500;
/** The leader first asks whether to compact this long after it starts syncing, then this often. */
const FIRST_COMPACTION_MS = 60_000;
const COMPACTION_EVERY_MS = 10 * 60_000;
/** The most jobs one round of compaction runs, so a large backlog spreads over several rounds. */
const COMPACTION_JOBS = 8;

/** Moves sync requests for one of the server's spaces. Results are untrusted: `syncOnce` checks them. */
export interface SyncTransport {
  push(
    request: { spaceID: SpaceID; deviceID: DeviceID; mutations: MutationEnvelope[] },
    signal: AbortSignal,
  ): Promise<unknown>;
  /** `segment` is how far the client has applied the segment at `after`, when partway through one. */
  pull(
    request: {
      spaceID: SpaceID;
      deviceID: DeviceID;
      after: Seq;
      segment?: SegmentProgress;
      limit: number;
    },
    signal: AbortSignal,
  ): Promise<unknown>;
  /**
   * Calls `onMessage` when the server announces new entries in the log, and
   * reports whether the feed is connected.
   * Returns a function that disconnects. Without it, background sync only polls.
   */
  events?(
    spaceID: SpaceID,
    onMessage: (message: FeedMessage) => void,
    onConnection: (connected: boolean) => void,
  ): () => void;
  /** The relay's compaction calls. Without them, this client never compacts. */
  compact?: CompactionTransport;
}

/** Splits envelopes, in order, into request-sized groups. */
function* bySize(envelopes: MutationEnvelope[]): Generator<MutationEnvelope[]> {
  let group: MutationEnvelope[] = [];
  let bytes = 0;
  for (const envelope of envelopes) {
    if (group.length && bytes + envelope.payload.length > PUSH_BATCH_BYTES) {
      yield group;
      group = [];
      bytes = 0;
    }
    group.push(envelope);
    bytes += envelope.payload.length;
  }
  if (group.length) yield group;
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
 * Pushes pending local transactions in batches. Returns the newer epoch the
 * outbox or the relay holds changes from, if any; this client's changes from
 * then on stay pending until it updates.
 */
async function pushPending({
  node,
  transport,
  spaceID,
  deviceID,
  epoch,
  accountKey,
  signal,
  restartDeadline,
}: AttemptContext): Promise<Epoch | undefined> {
  let after: MutationID | 0 = 0;
  for (;;) {
    const read = await abortable(() => node.readPendingTransactions(after, PUSH_BATCH), signal);
    const { pending, requiredEpoch } = sendablePending(read, epoch);
    const last = pending.at(-1);
    if (!last) return requiredEpoch;
    const envelopes = await abortable(
      () => encodePending(pending, { spaceID, deviceID, epoch }, accountKey),
      signal,
    );
    for (const mutations of bySize(envelopes)) {
      restartDeadline();
      const pushed = orThrow(
        parsePushResponse(
          await abortable(() => transport.push({ spaceID, deviceID, mutations }, signal), signal),
        ),
        "Invalid sync push response",
      );
      if (pushed.epoch > epoch) return pushed.epoch;
    }
    if (requiredEpoch !== undefined || read.length < PUSH_BATCH) return requiredEpoch;
    after = last.mutationID;
  }
}

/**
 * Pulls and applies the log page by page until the relay has no more. Throws
 * SyncUpdateRequiredError, after applying a page, once it holds changes from a
 * newer epoch.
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
  let pull: PullResponse;
  do {
    restartDeadline();
    const { cursor, segment } = await abortable(() => node.getSyncPosition(), signal);
    const body = await abortable(
      () =>
        transport.pull(
          { spaceID, deviceID, after: cursor, ...(segment && { segment }), limit: PULL_LIMIT },
          signal,
        ),
      signal,
    );
    pull = orThrow(
      parsePullResponse(body, { deviceID, after: cursor, ...(segment && { segment }) }),
      "Invalid sync pull response",
    );
    // Nothing new: skip the write transaction.
    if (!pull.entries.length) continue;
    const decoded = await abortable(() => decodePull(pull, { spaceID, epoch }, accountKey), signal);
    signal.throwIfAborted();
    // Once applying starts, drain its atomic commit rather than abandoning it.
    await node.applyPull(decoded);
    // Changes this client can read still apply before it stops.
    if (decoded.requiredEpoch) throw new SyncUpdateRequiredError(epoch, decoded.requiredEpoch);
  } while (pull.hasMore);
}

/**
 * One sync attempt: binds the database to the space on its first, pushes pending
 * local transactions, then pulls the log until caught up. Throws
 * SyncUpdateRequiredError, after applying everything this client can read, once
 * the log holds changes from a newer schema epoch.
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
    const context: AttemptContext = {
      node,
      transport,
      spaceID,
      deviceID,
      epoch,
      accountKey,
      signal,
      restartDeadline,
    };
    const requiredEpoch = await pushPending(context);
    await pullUntilCaughtUp(context);
    if (requiredEpoch !== undefined) throw new SyncUpdateRequiredError(epoch, requiredEpoch);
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

export type SyncClientOptions = {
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
   * When the leader asks the relay whether to compact its log: `firstAfterMs`
   * after it first syncs, then every `everyMs`. False never compacts.
   */
  compaction?: { firstAfterMs?: number; everyMs?: number } | false;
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
      readonly kind: "following";
      readonly resign: () => void;
      readonly share?: (status: SyncStatus) => void;
    }
  | {
      readonly kind: "leading";
      readonly resign: () => void;
      readonly share?: (status: SyncStatus) => void;
    };

/** A sync client for a database, or anything else with a `~sync` port and commit notifications. */
export function createSyncClient(
  db: { readonly "~sync": SyncPort; subscribe(callback: () => void): () => void },
  {
    spaceID,
    transport,
    timeoutMs = DEFAULT_SYNC_TIMEOUT_MS,
    accountKey,
    locks,
    compaction = {},
  }: SyncClientOptions,
): SyncClient {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 0x7fffffff) {
    throw new RangeError("Sync timeout must be a positive integer within the timer range");
  }
  let status: SyncStatus = { kind: "stopped" };
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of Array.from(listeners)) listener();
  };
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

  // Compaction runs beside sync, never inside an attempt: it reads and writes
  // only the relay, so it cannot delay sync or change local data.
  let nextCompactionAtMs: number | undefined;
  let compacting = false;
  function compactLater(signal: AbortSignal): void {
    const compact = transport.compact;
    if (!compact || compaction === false || compacting || role.kind !== "leading") return;
    const nowMs = Date.now();
    nextCompactionAtMs ??= nowMs + (compaction.firstAfterMs ?? FIRST_COMPACTION_MS);
    if (nowMs < nextCompactionAtMs) return;
    nextCompactionAtMs = nowMs + (compaction.everyMs ?? COMPACTION_EVERY_MS);
    compacting = true;
    const deadline = (callSignal: AbortSignal) =>
      AbortSignal.any([callSignal, AbortSignal.timeout(timeoutMs)]);
    const timed: CompactionTransport = {
      plan: (request, callSignal) => compact.plan(request, deadline(callSignal)),
      readLog: (request, callSignal) => compact.readLog(request, deadline(callSignal)),
      readSegment: (request, callSignal) => compact.readSegment(request, deadline(callSignal)),
      upload: (request, callSignal) => compact.upload(request, deadline(callSignal)),
      commit: (request, callSignal) => compact.commit(request, deadline(callSignal)),
    };
    void (async () => {
      try {
        const { epoch } = await db["~sync"].getSyncPosition();
        for (
          let jobs = 0;
          jobs < COMPACTION_JOBS && !signal.aborted && role.kind === "leading";
          jobs++
        ) {
          if (!(await compactOnce({ spaceID, epoch, accountKey, transport: timed, signal }))) break;
        }
      } catch (error) {
        if (!signal.aborted) console.warn("Compaction failed; sync continues without it", error);
      } finally {
        compacting = false;
      }
    })();
  }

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
      compactLater(signal);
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
    subscribe(callback) {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
  };
}
