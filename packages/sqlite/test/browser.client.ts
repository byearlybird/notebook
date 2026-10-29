// What browser.ts drives in each tab: one database, opened on load, from the package as published (`dist/`).
import { deleteDatabase, openDatabase } from "@byearlybird/sqlite";

export type TestTab = {
  isolated: boolean;
  put(key: string, value: number): Promise<void>;
  get(key: string): Promise<number | undefined>;
  deleteData(): Promise<void>;
};

const path = "browser-test.sqlite3";
const createTable = () =>
  db.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value ANY)");
const db = await openDatabase(path);
await createTable();
const tab: TestTab = {
  isolated: crossOriginIsolated,
  put: async (key, value) => {
    await db.exec("INSERT OR REPLACE INTO kv VALUES (?, ?)", [key, value]);
  },
  get: async (key) => {
    const rows = await db.exec("SELECT value FROM kv WHERE key = ?", [key]);
    return rows[0]?.value as number | undefined;
  },
  deleteData: async () => {
    await deleteDatabase(path);
    // The table went with the file; the next write needs it back.
    await createTable();
  },
};
Object.assign(window, { tab });
