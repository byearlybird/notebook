import type { Link } from "./database";
import { channelName, clientLock, parseMessage } from "./protocol";
import type { Message, Request } from "./protocol";
import { absurd } from "./types";

/** A tab's link, which can also wipe the database every tab shares. */
export type TabLink = Link & { wipe(): Promise<void> };

/**
 * Starts this tab's candidate to own the database, and returns a function that stops it. It calls
 * `onFailure` if it cannot open the database once it holds the lock.
 */
export type StartOwner = (onFailure: (error: Error) => void) => () => void;

export type TabLinkOptions = { name: string; locks: LockManager; startOwner: StartOwner };

type OwnerState =
  | { readonly kind: "waiting" }
  | { readonly kind: "owned"; readonly owner: string }
  | { readonly kind: "failed"; readonly error: Error }
  | { readonly kind: "closed" };

type Pending = {
  owner: string;
  request: Request;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

// A tab that owned the database went away with its connection, so SQLite rolled back what it left uncommitted.
const lostTransaction = () =>
  new Error(
    "The tab holding the SQLite database closed during this transaction, so none of it was saved",
  );
const lostCommit = () =>
  new Error(
    "The tab holding the SQLite database closed before confirming this commit, so it may or may not have been saved",
  );

/** Resolves once this tab can reach an owner, or rejects if its own candidate cannot open the database. */
export async function tabLink({ name, locks, startOwner }: TabLinkOptions): Promise<TabLink> {
  const client = crypto.randomUUID();
  // Held until this link closes, which tells the owner to roll back what it left open.
  let releaseClient!: () => void;
  await new Promise<void>((granted, rejected) => {
    locks
      .request(clientLock(client), () => {
        granted();
        return new Promise<void>((release) => (releaseClient = release));
      })
      .catch(rejected);
  });
  const channel = new BroadcastChannel(channelName(name));
  let state: OwnerState = { kind: "waiting" };
  let waiters: { resolve: (owner: string) => void; reject: (error: Error) => void }[] = [];
  const pending = new Map<number, Pending>();
  let nextID = 0;

  /** Moves to `next`, failing what can no longer be answered. */
  function transition(next: OwnerState) {
    state = next;
    for (const [id, call] of pending) {
      if (next.kind === "owned" && call.owner === next.owner) continue;
      pending.delete(id);
      call.reject(failure(call));
    }
    const ready = waiters;
    waiters = [];
    for (const waiter of ready)
      if (state.kind === "owned") waiter.resolve(state.owner);
      else waiter.reject(stateError());
  }
  function stateError(): Error {
    return state.kind === "failed" ? state.error : new Error("The SQLite database is closed");
  }
  function failure(call: Pending): Error {
    if (state.kind === "owned")
      return call.request.kind === "commit" ? lostCommit() : lostTransaction();
    return stateError();
  }

  channel.onmessage = ({ data }: MessageEvent) => {
    const message = parseMessage(data);
    if (!message) return;
    switch (message.kind) {
      case "owner":
        if (state.kind === "waiting" || (state.kind === "owned" && state.owner !== message.owner))
          transition({ kind: "owned", owner: message.owner });
        return;
      case "reply": {
        const call = pending.get(message.id);
        if (message.client !== client || !call || call.owner !== message.owner) return;
        pending.delete(message.id);
        if (message.reply.kind === "done") call.resolve(message.reply.value);
        else call.reject(new Error(message.reply.message));
        return;
      }
      case "who-owns":
      case "request":
        return;
      default:
        return absurd(message);
    }
  };
  const stopOwner = startOwner((error) => {
    if (state.kind !== "closed") transition({ kind: "failed", error });
  });
  channel.postMessage({ kind: "who-owns" } satisfies Message);

  function owner(): Promise<string> {
    switch (state.kind) {
      case "owned":
        return Promise.resolve(state.owner);
      case "waiting":
        return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
      case "failed":
      case "closed":
        return Promise.reject(stateError());
      default:
        return absurd(state);
    }
  }
  /** Sends `request` to `owner`; `id` names it, and a transaction it begins. */
  function post(owner: string, request: Request): { id: number; reply: Promise<unknown> } {
    const id = nextID++;
    const reply = new Promise<unknown>((resolve, reject) => {
      const call: Pending = { owner, request, resolve, reject };
      if (state.kind !== "owned" || state.owner !== owner) return reject(failure(call));
      pending.set(id, call);
      channel.postMessage({ kind: "request", owner, client, id, request } satisfies Message);
    });
    return { id, reply };
  }
  function close() {
    if (state.kind === "closed") return;
    transition({ kind: "closed" });
    channel.close();
    stopOwner();
    releaseClient();
  }

  const link: TabLink = {
    /**
     * A begin sent to an owner whose tab has just closed goes to the next owner, as nothing ran: tabs
     * close often, and a transaction that started right after one did would fail otherwise.
     */
    async begin() {
      for (;;) {
        const current = await owner();
        const { id: tx, reply } = post(current, { kind: "begin" });
        try {
          await reply;
        } catch (error) {
          if (state.kind === "owned" && state.owner === current) throw error;
          continue;
        }
        return (step) => post(current, { ...step, tx }).reply;
      }
    },
    async wipe() {
      try {
        await post(await owner(), { kind: "delete" }).reply;
      } finally {
        close();
      }
    },
    close,
  };
  try {
    await owner();
  } catch (error) {
    close();
    throw error;
  }
  return link;
}
