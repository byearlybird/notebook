import { isCount } from "@studio/utils";
export type Key = readonly (string | number)[];
export type Entry = { key: Key; value: JsonValue };
/** A scan bound. It covers, or leaves out, every key that starts with `key`. */
export type Bound = { key: Key; inclusive: boolean };
/** Keys starting with `prefix`, optionally narrowed to those from `start` up to `end`. */
export type Range = { prefix: Key; start?: Bound; end?: Bound };
/** `after` continues an earlier scan in the same direction; `reverse` scans from the last key down. */
type ScanOptions = { limit: number; after?: Key; reverse?: boolean };
export type Page<T> = { items: T[]; hasMore: boolean };

export interface StorageReader {
  get(key: Key): Promise<JsonValue | undefined>;
  getMany(keys: readonly Key[]): Promise<(JsonValue | undefined)[]>;
  scan(range: Range, options: ScanOptions): Promise<Page<Entry>>;
}
export interface StorageWriter extends StorageReader {
  putMany(entries: readonly Entry[]): Promise<void>;
  removeMany(keys: readonly Key[]): Promise<void>;
}
export interface StorageAdapter {
  /** Await only operations on the supplied transaction, never timers or I/O. */
  read<T>(run: (tx: StorageReader) => T | Promise<T>): Promise<T>;
  write<T>(run: (tx: StorageWriter) => T | Promise<T>): Promise<T>;
  close(): Promise<void>;
  /**
   * Set when other handles, such as other browser tabs, can open the same
   * data. It identifies that data, so handles can announce changes to each other.
   */
  readonly sharedName?: string;
}

/**
 * Where a database keeps its data, before it is opened. Creating one does no
 * I/O, so the same descriptor can be opened again, such as with a relay once
 * the user signs in.
 */
export type StorageDescriptor = { open(): Promise<StorageAdapter> };

export type EncodedEntry = { key: Uint8Array; value: string };
export interface NativeTransaction {
  getMany(keys: Uint8Array[]): Promise<(string | undefined)[]>;
  scan(range: EncodedScan): Promise<Page<EncodedEntry>>;
  putMany(entries: EncodedEntry[]): Promise<void>;
  removeMany(keys: Uint8Array[]): Promise<void>;
}
interface Driver {
  run<T>(writable: boolean, callback: (tx: NativeTransaction) => Promise<T>): Promise<T>;
  close(): void | Promise<void>;
}

/** Serializes calls without retrying callbacks. Also used across SQLite handles. */
export class SerialQueue {
  #tail: Promise<unknown> = Promise.resolve();
  run<T>(action: () => T | Promise<T>): Promise<T> {
    const task = this.#tail.then(action);
    this.#tail = task.catch(() => {});
    return task;
  }
}

/** Sticky failure and lifetime control shared by storage and database transactions. */
export function transactionQueue() {
  const serial = new SerialQueue();
  let accepting = true;
  let failure: { error: unknown } | undefined;
  let tail: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(action: () => T | Promise<T>): Promise<T> => {
    if (!accepting) return Promise.reject(new Error("Transaction callback has finished"));
    const task = serial.run(async () => {
      if (failure) throw failure.error;
      try {
        return await action();
      } catch (error) {
        failure = { error };
        throw error;
      }
    });
    tail = task.catch(() => {});
    return task;
  };
  /**
   * Runs `prepare` now, so it checks and captures its input at the call, then
   * queues `execute` with what it returned. A throw from `prepare` is queued
   * instead, so it fails the transaction like a failing operation.
   */
  const enqueuePrepared = <Input, Output>(
    prepare: () => Input,
    execute: (input: Input) => Output | Promise<Output>,
  ): Promise<Output> => {
    let input: Input;
    try {
      input = prepare();
    } catch (error) {
      return enqueue(() => {
        throw error;
      });
    }
    return enqueue(() => execute(input));
  };
  const stop = () => {
    accepting = false;
  };
  const finish = async () => {
    stop();
    await tail;
    if (failure) throw failure.error;
  };
  return { enqueue, enqueuePrepared, stop, finish };
}

async function runCallback<T>(
  native: NativeTransaction,
  writable: boolean,
  callback: (tx: StorageWriter) => T | Promise<T>,
): Promise<T> {
  const queue = transactionQueue();
  const requireWrite = () => {
    if (!writable) throw new Error("Read-only storage transaction");
  };
  const decodeValue = (value: string | undefined): JsonValue | undefined =>
    value === undefined ? undefined : JSON.parse(value);
  // Each operation prepares its input at the call, so mutations by the caller cannot change queued input.
  const reader: StorageReader = {
    get: (key) =>
      queue.enqueuePrepared(
        () => encodeKey(key),
        async (encoded) => decodeValue((await native.getMany([encoded]))[0]),
      ),
    getMany: (keys) =>
      queue.enqueuePrepared(
        () => keys.map(encodeKey),
        async (encoded) => (await native.getMany(encoded)).map(decodeValue),
      ),
    scan: (range, options) =>
      queue.enqueuePrepared(
        () => encodeScan(range, options),
        async (encoded) => {
          if (encoded.empty) return { items: [], hasMore: false };
          const page = await native.scan(encoded);
          return {
            items: page.items.map(({ key, value }) => ({
              key: decodeKey(key),
              value: JSON.parse(value) as JsonValue,
            })),
            hasMore: page.hasMore,
          };
        },
      ),
  };
  const writer: StorageWriter = {
    ...reader,
    putMany: (entries: readonly Entry[]) =>
      queue.enqueuePrepared(
        () => {
          requireWrite();
          return entries.map(({ key, value }) => ({
            key: encodeKey(key),
            value: canonicalJSON(value),
          }));
        },
        (entries) => native.putMany(entries),
      ),
    removeMany: (keys: readonly Key[]) =>
      queue.enqueuePrepared(
        () => {
          requireWrite();
          return keys.map(encodeKey);
        },
        (keys) => native.removeMany(keys),
      ),
  };
  try {
    const result = await callback(writer);
    await queue.finish();
    return result;
  } catch (error) {
    // Drain already queued operations before the driver's rollback releases locks.
    queue.stop();
    await queue.finish().catch(() => {});
    throw error;
  }
}

export function createStorageAdapter(driver: Driver, sharedName?: string): StorageAdapter {
  let closePromise: Promise<void> | undefined;
  const pending = new Set<Promise<unknown>>();
  const run = <T>(
    writable: boolean,
    callback: (tx: StorageWriter) => T | Promise<T>,
  ): Promise<T> => {
    if (closePromise) return Promise.reject(new Error("Storage is closed"));
    const task = driver.run(writable, (native) => runCallback(native, writable, callback));
    pending.add(task);
    void task.then(
      () => pending.delete(task),
      () => pending.delete(task),
    );
    return task;
  };
  return {
    ...(sharedName === undefined ? {} : { sharedName }),
    read: (callback) => run(false, callback),
    write: (callback) => run(true, callback),
    close() {
      closePromise ??= Promise.allSettled(pending).then(async () => {
        await driver.close();
      });
      return closePromise;
    },
  };
}

type JsonPrimitive = string | number | boolean | null;

export type JsonObject = { [key: string]: JsonValue };

type JsonArray = JsonValue[];

export type JsonValue = JsonPrimitive | JsonObject | JsonArray;

/**
 * Whether a value is JSON storage can hold. It encodes the value, so there is
 * one set of rules for what JSON is, `canonicalJSON`'s.
 */
export function isJsonValue(value: unknown): value is JsonValue {
  try {
    canonicalJSON(value as JsonValue);
    return true;
  } catch (error) {
    if (error instanceof TypeError) return false;
    throw error;
  }
}

// Canonical JSON: object keys in UTF-16 order, array order preserved, -0 normalized.
// Validate before encoding so unsupported JS values cannot disappear in serialization.
export function canonicalJSON(value: JsonValue): string {
  const ancestors = new Set<object>();
  function encode(value: unknown): string {
    if (value === null || typeof value === "string" || typeof value === "boolean")
      return JSON.stringify(value);
    if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
    if (!value || typeof value !== "object" || ancestors.has(value))
      throw new TypeError("Expected finite, acyclic JSON data");
    ancestors.add(value);
    let result: string;
    if (Array.isArray(value)) {
      if (
        Object.keys(value).length !== value.length ||
        Object.getOwnPropertySymbols(value).length
      ) {
        throw new TypeError("Expected a JSON array without holes or extra properties");
      }
      const items: string[] = [];
      for (let i = 0; i < value.length; i++) {
        if (!Object.hasOwn(value, i)) throw new TypeError("Expected a JSON array without holes");
        items.push(encode(value[i]));
      }
      result = `[${items.join(",")}]`;
    } else {
      if (
        (Object.getPrototypeOf(value) !== Object.prototype &&
          Object.getPrototypeOf(value) !== null) ||
        Object.getOwnPropertySymbols(value).length
      ) {
        throw new TypeError("Expected a JSON object");
      }
      const fields = value as Record<string, unknown>;
      result = `{${Object.keys(fields)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${encode(fields[key])}`)
        .join(",")}}`;
    }
    ancestors.delete(value);
    return result;
  }
  return encode(value);
}

// Tagged components; signed safe integers as offset big-endian u64,
// strings as escaped UTF-16BE. Zero terminates a string, 0x00ff encodes a zero
// byte. Concatenation preserves component boundaries and prefix ordering.
export function encodeKey(key: Key): Uint8Array {
  if (!Array.isArray(key)) throw new TypeError("Storage key must be an array");
  const bytes: number[] = [];
  for (const component of key) {
    if (typeof component === "number") {
      if (!Number.isSafeInteger(component))
        throw new TypeError("Key numbers must be safe integers");
      bytes.push(1);
      let number = BigInt(component) + BigInt(Number.MAX_SAFE_INTEGER);
      const encoded = Array.from({ length: 8 }, () => 0);
      for (let i = 7; i >= 0; i--) {
        encoded[i] = Number(number & 255n);
        number >>= 8n;
      }
      bytes.push(...encoded);
    } else if (typeof component === "string") {
      bytes.push(2);
      for (let i = 0; i < component.length; i++) {
        const unit = component.charCodeAt(i);
        for (const byte of [unit >>> 8, unit & 255]) {
          bytes.push(byte);
          if (byte === 0) bytes.push(255);
        }
      }
      bytes.push(0, 0);
    } else throw new TypeError("Key components must be strings or safe integers");
  }
  return Uint8Array.from(bytes);
}

function decodeKey(bytes: Uint8Array): Key {
  const key: (string | number)[] = [];
  let i = 0;
  while (i < bytes.length) {
    const tag = bytes[i++];
    if (tag === 1) {
      if (i + 8 > bytes.length) throw new Error("Invalid encoded key");
      let value = 0n;
      for (let end = i + 8; i < end; i++) value = (value << 8n) | BigInt(bytes[i]!);
      key.push(Number(value - BigInt(Number.MAX_SAFE_INTEGER)));
    } else if (tag === 2) {
      const units: number[] = [];
      let high: number | undefined;
      let ended = false;
      while (i < bytes.length) {
        const byte = bytes[i++]!;
        if (byte === 0) {
          const escape = bytes[i++];
          if (escape === 0) {
            ended = true;
            break;
          }
          if (escape !== 255) throw new Error("Invalid encoded key");
        }
        if (high === undefined) high = byte;
        else {
          units.push((high << 8) | byte);
          high = undefined;
        }
      }
      if (!ended || high !== undefined) throw new Error("Invalid encoded key");
      let value = "";
      for (let start = 0; start < units.length; start += 4096)
        value += String.fromCharCode(...units.slice(start, start + 4096));
      key.push(value);
    } else throw new Error("Invalid encoded key");
  }
  return key;
}

export function compareBytes(left: Uint8Array, right: Uint8Array): number {
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i] !== right[i]) return left[i]! - right[i]!;
  }
  return left.length - right.length;
}
function successor(bytes: Uint8Array): Uint8Array | undefined {
  for (let i = bytes.length - 1; i >= 0; i--) {
    if (bytes[i] !== 255) {
      const next = bytes.slice(0, i + 1);
      next[i] = next[i]! + 1;
      return next;
    }
  }
  return undefined;
}
/**
 * A scan as byte bounds: keys from `lower` (left out itself when `exclusive`) up
 * to, not including, `upper`, read from the low end or, with `reverse`, the high end.
 */
export type EncodedScan = {
  lower: Uint8Array;
  upper?: Uint8Array;
  exclusive: boolean;
  limit: number;
  reverse: boolean;
  empty: boolean;
};
function encodeScan(range: Range, options: ScanOptions): EncodedScan {
  if (!isCount(options.limit, 1))
    throw new RangeError("Scan limit must be a positive safe integer");
  let lower = encodeKey(range.prefix);
  let upper = successor(lower);
  let exclusive = false;
  let empty = false;
  const lowerTo = (bound: Uint8Array | undefined) => {
    if (!bound) empty = true;
    else if (compareBytes(bound, lower) > 0) {
      lower = bound;
      exclusive = false;
    }
  };
  const upperTo = (bound: Uint8Array | undefined) => {
    if (bound && (!upper || compareBytes(bound, upper) < 0)) upper = bound;
  };
  // Keys extending a bound sort after it, so a subtree ends just before the bound's successor.
  if (range.start)
    lowerTo(
      range.start.inclusive ? encodeKey(range.start.key) : successor(encodeKey(range.start.key)),
    );
  if (range.end)
    upperTo(range.end.inclusive ? successor(encodeKey(range.end.key)) : encodeKey(range.end.key));
  if (options.after !== undefined) {
    const after = encodeKey(options.after);
    if (options.reverse) upperTo(after);
    else if (compareBytes(after, lower) >= 0) {
      lower = after;
      exclusive = true;
    }
  }
  if (upper && compareBytes(lower, upper) >= 0) empty = true;
  return {
    lower,
    upper,
    exclusive,
    limit: options.limit,
    reverse: options.reverse === true,
    empty,
  };
}
