import { SyncedObject } from "@starlingdb/cloudflare";

/**
 * One space's StarlingDB database: the server's copy of what an app keeps in StarlingDB rather
 * than in a Starling space, which each of the account's devices syncs with
 * (docs/decisions/plates-starlingdb.md). Its records arrive sealed with the account's key, and
 * a merge compares only their stamps, so the object needs no key and can read none of them.
 * `destroy` deletes it for good: every sync is answered 410 from then on.
 */
export class DatabaseObject extends SyncedObject {}
