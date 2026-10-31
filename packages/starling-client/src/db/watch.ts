/** The reads a watched read can make, each naming its collection first. */
type Reads = {
  get(collection: string, ...rest: unknown[]): Promise<unknown>;
  state(collection: string, ...rest: unknown[]): Promise<unknown>;
  query(collection: string, ...rest: unknown[]): Promise<unknown>;
  queryPage(collection: string, ...rest: unknown[]): Promise<unknown>;
  count(collection: string, ...rest: unknown[]): Promise<unknown>;
  countBy(collection: string, ...rest: unknown[]): Promise<unknown>;
};

/** What `watch` needs from a database. */
export interface WatchSource<Tx extends Reads> {
  read<Result>(run: (tx: Tx) => Result | Promise<Result>): Promise<Result>;
  subscribe(callback: (collections: ReadonlySet<string>) => void): () => void;
}

/** A database whose reads can be watched. */
export interface Watchable<Tx extends object> {
  /**
   * Runs `read` on one snapshot, as `read` does, then reruns it after every
   * commit to a collection it read, until the returned function is called.
   * Results from outdated reads are dropped. Failures go to `onError`, which
   * logs them by default.
   */
  watch<Data>(
    read: (tx: Tx) => Data | Promise<Data>,
    onData: (data: Awaited<Data>) => void,
    onError?: (error: unknown) => void,
  ): () => void;
}

function overlaps(changed: ReadonlySet<string>, used: ReadonlySet<string>): boolean {
  for (const collection of changed) if (used.has(collection)) return true;
  return false;
}

function reportError(error: unknown) {
  console.error("Watched read failed", error);
}

/**
 * Runs `read` on a snapshot and reruns it after every commit to a collection it
 * read, until stopped. Each result goes to `onData`, each failure to `onError`.
 */
export function watch<Tx extends Reads, Data>(
  db: WatchSource<Tx>,
  read: (tx: Tx) => Data | Promise<Data>,
  onData: (data: Awaited<Data>) => void,
  onError: (error: unknown) => void = reportError,
): () => void {
  let stopped = false;
  let latestRead = 0;
  // The collections the latest finished read used, and the commits seen while the latest read runs.
  let watched: ReadonlySet<string> = new Set();
  let changedDuringRead = new Set<string>();

  function deliver<Value>(callback: (value: Value) => void, value: Value) {
    // A listener error must not fail the write that triggered this refresh.
    try {
      callback(value);
    } catch (error) {
      console.error("Watch listener failed", error);
    }
  }

  async function refresh() {
    // Only the newest read can deliver; an earlier read may finish later.
    const current = ++latestRead;
    const used = new Set<string>();
    const changed = (changedDuringRead = new Set());
    // Naming a collection counts as reading it.
    const track = (tx: Tx): Tx => ({
      ...tx,
      get: (collection, ...rest) => {
        used.add(collection);
        return tx.get(collection, ...rest);
      },
      state: (collection, ...rest) => {
        used.add(collection);
        return tx.state(collection, ...rest);
      },
      query: (collection, ...rest) => {
        used.add(collection);
        return tx.query(collection, ...rest);
      },
      queryPage: (collection, ...rest) => {
        used.add(collection);
        return tx.queryPage(collection, ...rest);
      },
      count: (collection, ...rest) => {
        used.add(collection);
        return tx.count(collection, ...rest);
      },
      countBy: (collection, ...rest) => {
        used.add(collection);
        return tx.countBy(collection, ...rest);
      },
    });
    let deliverResult: () => void;
    try {
      const data = await db.read((tx) => read(track(tx)));
      deliverResult = () => deliver(onData, data);
    } catch (error) {
      deliverResult = () => deliver(onError, error);
    }
    if (stopped || current !== latestRead) return;
    watched = used;
    deliverResult();
    // A commit can land after the snapshot but before the read learned what it used.
    if (overlaps(changed, used)) void refresh();
  }

  const unsubscribe = db.subscribe((collections) => {
    for (const collection of collections) changedDuringRead.add(collection);
    if (overlaps(collections, watched)) void refresh();
  });
  void refresh();

  return () => {
    if (stopped) return;
    stopped = true;
    unsubscribe();
  };
}
