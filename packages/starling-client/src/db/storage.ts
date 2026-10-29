import type { Database } from "@byearlybird/sqlite";

/**
 * Where a database keeps its records, before it is opened: a SQLite database
 * from `@byearlybird/sqlite`, whose tables and statements are the engine's.
 * Creating one does no I/O, so the same descriptor can be opened again, such as
 * with a relay once the user signs in.
 */
export type StorageDescriptor = {
  open(): Promise<Database>;
  /** Removes the records for every handle, such as every tab; signing out and resets call it. */
  delete(): Promise<void>;
  /** Names the shared store for cross-tab change announcements, when tabs share it. */
  readonly sharedName?: string;
};

/** Serializes calls without retrying callbacks. */
class SerialQueue {
  #tail: Promise<unknown> = Promise.resolve();
  run<T>(action: () => T | Promise<T>): Promise<T> {
    const task = this.#tail.then(action);
    this.#tail = task.catch(() => {});
    return task;
  }
}

/** Sticky failure and lifetime control for a database transaction. */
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
