import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import type { Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import type { Link } from "./database";
import { createServer } from "./owner";
import { openConnection } from "./sql";

let sqlite3: Promise<Sqlite3Static> | undefined;

/** A link to a server in this process over a fresh in-memory database: no worker, lock or channel. */
export async function memoryLink(): Promise<Link> {
  const module = await (sqlite3 ??= sqlite3InitModule());
  const server = createServer({
    open: () => openConnection(module, new module.oo1.DB(":memory:")),
    delete: () => Promise.reject(new Error("An in-memory SQLite database cannot be deleted")),
  });
  const client = "memory";
  let nextID = 0;
  return {
    async begin() {
      const tx = nextID++;
      await server.handle(client, tx, { kind: "begin" });
      return (step) => server.handle(client, nextID++, { ...step, tx });
    },
    close: () => server.close(),
  };
}
