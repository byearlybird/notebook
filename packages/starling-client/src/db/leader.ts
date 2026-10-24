import { absurd, Err, isRecord, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { parseEpoch } from "@byearlybird/starling-protocol/ids";
import type { Epoch } from "@byearlybird/starling-protocol/ids";
import { SyncUpdateRequiredError } from "./sync";
import type { SyncStatus } from "./sync-client";

/** The part of the Web Locks API leader election uses. */
export type LockManagerLike = {
  request(
    name: string,
    options: { signal?: AbortSignal },
    callback: () => Promise<void>,
  ): Promise<unknown>;
};

/** How a leader's status travels to followers, which cannot receive error objects intact. */
type SharedStatus =
  | { readonly kind: "stopped" }
  | { readonly kind: "syncing" }
  | { readonly kind: "idle" }
  | { readonly kind: "retrying"; readonly message: string }
  | { readonly kind: "update-required"; readonly requiredEpoch: Epoch };
/** `epoch` is the leader's; followers on an earlier one must update, since a newer version now syncs their data. */
type StatusMessage =
  | { readonly kind: "query" }
  | { readonly kind: "status"; readonly epoch: Epoch; readonly status: SharedStatus };

function shareStatus(status: SyncStatus): SharedStatus {
  switch (status.kind) {
    case "retrying":
      return {
        kind: "retrying",
        message: status.error instanceof Error ? status.error.message : String(status.error),
      };
    case "update-required":
      return { kind: "update-required", requiredEpoch: status.error.requiredEpoch };
    case "stopped":
    case "syncing":
    case "idle":
      return { kind: status.kind };
    default:
      return absurd(status);
  }
}

function receiveStatus(shared: Exclude<SharedStatus, { kind: "update-required" }>): SyncStatus {
  switch (shared.kind) {
    case "retrying":
      return { kind: "retrying", error: new Error(shared.message) };
    case "stopped":
    case "syncing":
    case "idle":
      return { kind: shared.kind };
    default:
      return absurd(shared);
  }
}

const invalidMessage = Err({ kind: "invalid", label: "sync status message" } as const);

/** Other clients may run older or newer code, so their messages are parsed like any input. */
function parseStatusMessage(value: unknown): Result<StatusMessage, ParseError> {
  if (!isRecord(value)) return invalidMessage;
  if (value.kind === "query") return Ok({ kind: "query" });
  if (value.kind !== "status") return invalidMessage;
  const epoch = parseEpoch(value.epoch);
  if (!epoch.ok) return epoch;
  const status = parseSharedStatus(value.status);
  return status.ok ? Ok({ kind: "status", epoch: epoch.value, status: status.value }) : status;
}

function parseSharedStatus(value: unknown): Result<SharedStatus, ParseError> {
  if (!isRecord(value)) return invalidMessage;
  switch (value.kind) {
    case "stopped":
    case "syncing":
    case "idle":
      return Ok({ kind: value.kind });
    case "retrying":
      return typeof value.message === "string"
        ? Ok({ kind: "retrying", message: value.message })
        : invalidMessage;
    case "update-required": {
      const requiredEpoch = parseEpoch(value.requiredEpoch);
      return requiredEpoch.ok
        ? Ok({ kind: "update-required", requiredEpoch: requiredEpoch.value })
        : requiredEpoch;
    }
    default:
      return invalidMessage;
  }
}

export type ElectionOptions = {
  /** The shared storage's name; clients on the same name elect one leader. */
  name: string;
  lockManager: LockManagerLike;
  /** Aborts once the client stops; no status applies or leadership starts after it. */
  signal: AbortSignal;
  /** This client's schema epoch. */
  epoch: Promise<Epoch>;
  /** This client's status, which a leader sends to followers that ask. */
  status: () => SyncStatus;
  /** Starts leading. Returns a function that stops. */
  onLead: () => () => void;
  /** The status this client shows while following: the leader's, or that it must update. */
  onStatus: (status: SyncStatus) => void;
};

/** This client's place in an election, which it leaves with `stop`. */
export type Election = {
  /** Sends the leader's status to followers. */
  share: (status: SyncStatus) => void;
  /** Gives up leading, or waiting to lead, once this client cannot sync. */
  resign: () => void;
  /** Resigns and stops hearing from other clients. */
  stop: () => void;
};

/** Waits for the lock, leads while holding it, and shares status with the other clients on `name`. */
export function electLeader({
  name,
  lockManager,
  signal,
  epoch: ownEpoch,
  status,
  onLead,
  onStatus,
}: ElectionOptions): Election {
  const waiting = new AbortController();
  // Set while this client leads.
  let release: (() => void) | undefined;
  const isFinal = () => status().kind === "update-required";
  const statusChannel = new BroadcastChannel(`sync-status:${name}`);
  const resign = () => {
    waiting.abort();
    release?.();
  };
  // Messages wait on the same promise, so they leave and apply in order.
  const share = (next: SyncStatus) =>
    void ownEpoch.then((epoch) =>
      statusChannel.postMessage({
        kind: "status",
        epoch,
        status: shareStatus(next),
      } satisfies StatusMessage),
    );
  statusChannel.onmessage = ({ data }: MessageEvent) => {
    const message = parseStatusMessage(data);
    if (!message.ok) return;
    if (message.value.kind === "query") {
      if (release) share(status());
      return;
    }
    const { epoch: leaderEpoch, status: shared } = message.value;
    void ownEpoch.then((epoch) => {
      if (signal.aborted || release || isFinal()) return;
      const required = shared.kind === "update-required" ? shared.requiredEpoch : leaderEpoch;
      if (epoch < required) {
        onStatus({
          kind: "update-required",
          error: new SyncUpdateRequiredError(epoch, required),
        });
        waiting.abort();
        return;
      }
      // An out-of-date leader is about to resign; this client may take over.
      if (shared.kind === "update-required") return;
      onStatus(receiveStatus(shared));
    });
  };
  // Shows that another client is syncing until the leader answers.
  onStatus({ kind: "syncing" });
  statusChannel.postMessage({ kind: "query" } satisfies StatusMessage);
  const lockSignal = AbortSignal.any([signal, waiting.signal]);
  lockManager
    .request(`sync:${name}`, { signal: lockSignal }, () => {
      if (signal.aborted || isFinal()) return Promise.resolve();
      const stopLeading = onLead();
      return new Promise<void>((resolve) => {
        release = () => {
          release = undefined;
          stopLeading();
          resolve();
        };
      });
    })
    // Stopping or resigning before the lock is granted rejects the request; anything else is a bug.
    .catch((error: unknown) => {
      if (!lockSignal.aborted) console.error("Sync leader election failed", error);
    });
  return {
    share,
    resign,
    stop: () => {
      resign();
      statusChannel.close();
    },
  };
}
