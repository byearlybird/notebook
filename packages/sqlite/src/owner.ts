import { channelName, clientLock, ownerLock, parseMessage } from "./protocol";
import type { Message, Reply, Request } from "./protocol";
import { absurd } from "./types";
import type { Connection } from "./sql";

/** A database once opened: connections to it, and its deletion. */
export type Files = {
  open(): Connection;
  /** Deletes the database; called only with every connection closed. */
  delete(): Promise<void>;
};

/** Runs requests from any number of clients on one connection, one transaction at a time. */
export type Server = {
  /** Answers `client`'s request `id`, which names the transaction it begins. */
  handle(client: string, id: number, request: Request): Promise<unknown>;
  /** Rolls back what `client` left open, when it goes away. */
  forget(client: string): void;
  close(): void;
};

/** Runs actions one after another, each starting once the one before has settled. */
class SerialQueue {
  #tail: Promise<unknown> = Promise.resolve();
  run<T>(action: () => T | Promise<T>): Promise<T> {
    const task = this.#tail.then(action);
    this.#tail = task.catch(() => {});
    return task;
  }
}

type Transaction = {
  client: string;
  /** Settles once every step so far has run, whether or not it failed: a failed statement is the client's to handle. */
  turn: Promise<void>;
  /** Hands the connection to the next transaction. */
  end: () => void;
};

// Without this, the statements after an error SQLite rolled back for, such as `INSERT OR ROLLBACK`'s,
// would each commit on their own.
const endedTransaction = () =>
  new Error(
    "This SQLite transaction already ended, rolled back after an error or ended by one of its own statements, so this was not run",
  );

export function createServer(files: Files): Server {
  let connection = files.open();
  const turns = new SerialQueue();
  const transactions = new Map<string, Transaction>();

  function begin(id: string, client: string): Promise<unknown> {
    let end!: () => void;
    const ended = new Promise<void>((resolve) => (end = resolve));
    let start!: () => void;
    const started = new Promise<void>((resolve) => (start = resolve));
    void turns.run(() => {
      start();
      return ended;
    });
    const begun = started.then(() => connection.begin());
    transactions.set(id, { client, turn: begun, end });
    // A transaction that never began holds no turn.
    return begun.catch((error: unknown) => {
      transactions.delete(id);
      end();
      throw error;
    });
  }

  function step(id: string, run: () => unknown): Promise<unknown> {
    const transaction = transactions.get(id);
    if (!transaction) return Promise.reject(new Error("No such SQLite transaction is open"));
    const result = transaction.turn.then(run);
    transaction.turn = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  function finish(id: string, commit: boolean): Promise<unknown> {
    const transaction = transactions.get(id);
    if (!transaction) return Promise.reject(new Error("No such SQLite transaction is open"));
    transactions.delete(id);
    return transaction.turn
      .then(() => {
        if (!commit) return connection.rollback();
        if (!connection.inTransaction()) throw endedTransaction();
        try {
          connection.commit();
        } catch (error) {
          connection.rollback();
          throw error;
        }
      })
      .finally(transaction.end);
  }

  return {
    handle(client, id, request) {
      const key = (tx: number) => `${client}:${tx}`;
      switch (request.kind) {
        case "begin":
          return begin(key(id), client);
        case "run": {
          const { sql, params } = request.operation;
          return step(key(request.tx), () => {
            if (!connection.inTransaction()) throw endedTransaction();
            return connection.exec(sql, params);
          });
        }
        case "commit":
          return finish(key(request.tx), true);
        case "rollback":
          return finish(key(request.tx), false);
        case "delete":
          return turns.run(async () => {
            connection.close();
            try {
              await files.delete();
            } finally {
              connection = files.open();
            }
          });
        default:
          return absurd(request);
      }
    },
    forget(client) {
      for (const [id, transaction] of transactions)
        if (transaction.client === client) void finish(id, false).catch(() => {});
    },
    close: () => connection.close(),
  };
}

type OwnerOptions = {
  name: string;
  locks: LockManager;
  /** Opens the files once this worker holds the lock. A rejection gives the lock up and rejects `runOwner`. */
  acquire: () => Promise<Files>;
  /** Stops serving and gives the lock up, as a tab does when it closes. Workers never stop on their own. */
  signal: AbortSignal;
};

/** Waits for `name`'s lock, then serves every tab's transactions until `signal` aborts. */
export async function runOwner({ name, locks, acquire, signal }: OwnerOptions): Promise<void> {
  await locks
    .request(ownerLock(name), { signal }, async () => {
      const files = await acquire();
      const stop = serve(name, files, locks);
      await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      stop();
    })
    // Stopping before the lock is granted rejects the request; anything else is the owner's failure.
    .catch((error: unknown) => {
      if (!signal.aborted) throw error;
    });
}

/** Serves `name`'s requests from the channel. Returns a function that stops. */
function serve(name: string, files: Files, locks: LockManager): () => void {
  const owner = crypto.randomUUID();
  const channel = new BroadcastChannel(channelName(name));
  const stopping = new AbortController();
  const server = createServer(files);
  const watched = new Set<string>();
  const announce = () => channel.postMessage({ kind: "owner", owner } satisfies Message);

  /** Rolls back what `client` left open once its lock frees, when it closes or its tab goes away. */
  function watch(client: string) {
    if (watched.has(client)) return;
    watched.add(client);
    locks
      .request(clientLock(client), { signal: stopping.signal }, async () => {
        watched.delete(client);
        server.forget(client);
      })
      .catch((error: unknown) => {
        if (!stopping.signal.aborted) console.error("Watching a SQLite client failed", error);
      });
  }

  channel.onmessage = ({ data }: MessageEvent) => {
    const message = parseMessage(data);
    if (!message) return;
    switch (message.kind) {
      case "who-owns":
        return announce();
      case "request": {
        if (message.owner !== owner) return;
        const { client, id } = message;
        watch(client);
        const reply = (reply: Reply) => {
          if (stopping.signal.aborted) return;
          channel.postMessage({ kind: "reply", owner, client, id, reply } satisfies Message);
        };
        server.handle(client, id, message.request).then(
          (result) => reply({ kind: "done", value: result }),
          (error: unknown) =>
            reply({
              kind: "failed",
              message: error instanceof Error ? error.message : String(error),
            }),
        );
        return;
      }
      case "owner":
      case "reply":
        return;
      default:
        return absurd(message);
    }
  };
  announce();
  return () => {
    stopping.abort();
    channel.close();
    server.close();
  };
}
