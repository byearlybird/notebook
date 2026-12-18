import { SyncedObject } from "@starlingdb/cloudflare";

/**
 * Records arrive sealed with the account's key, and a merge compares only their stamps, so the
 * object needs no key and can read none of them. `destroy` deletes it for good: every sync is
 * answered 410 from then on.
 */
export class DatabaseObject extends SyncedObject {}
