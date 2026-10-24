/**
 * Names a collection's record type. The type travels on a value, `type<T>()`,
 * so `collection()` infers the record type while still checking `key` and
 * `indexes` against it. The database does not validate records.
 */
export interface RecordType<T extends object> {
  /** Type only: never set. */
  readonly "~record"?: T;
}

const recordType: RecordType<object> = Object.freeze({});

/** Names a collection's record type: `collection({ schema: type<Note>(), key: "id" })`. */
export function type<T extends object>(): RecordType<T> {
  return recordType as RecordType<T>;
}

/** Whether a value was made by `type()`. */
export function isRecordType(value: unknown): value is RecordType<object> {
  return value === recordType;
}
