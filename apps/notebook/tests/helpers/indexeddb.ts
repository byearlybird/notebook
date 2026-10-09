import { Dexie } from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";

// The cloud addon opens the database as soon as it is constructed, so this
// module must be imported before anything that creates one.
Dexie.dependencies.indexedDB = indexedDB;
Dexie.dependencies.IDBKeyRange = IDBKeyRange;
