import { DatabaseIDSchema } from "@studio/contract/ids";
import type { DataTarget } from "@byearlybird/starling-client";
import type { NotebookHandle } from "../db";
import { FIRST_NOTEBOOK } from "./notebook-list";
import type { HomeHandle, NotebookID } from "./notebook-list";

export type NotebookRef = { readonly target: DataTarget; readonly notebookID: NotebookID };

export type NotebookOpeners = {
  home(target: DataTarget): HomeHandle;
  notebook(ref: NotebookRef): NotebookHandle;
};

/** Names Home as the hooks and `client.open` take it: an account's is the encrypted one. */
export const homeOf = (target: DataTarget) =>
  [target.kind === "local" ? "home" : "accountHome", target] as const;
export const notebookOf = (ref: NotebookRef) =>
  [ref.target.kind === "local" ? "notebook" : "accountNotebook", ref] as const;

/**
 * Every notebook a target holds, as one handle, for what has to cover them all: joining an
 * account, the check for unsent changes, and deleting a device's data. The list is Home's, so a
 * notebook created on another device and never synced here is synced as part of `sync`.
 */
export type AllNotebooks = {
  sync(): Promise<void>;
  close(): Promise<void>;
  destroy(): Promise<void>;
  isEmpty(): Promise<boolean>;
  /**
   * Adds what `to` lacks, leaving what it holds as it is, so copying twice adds nothing. A notebook
   * `to` has deleted is copied into another, as its ID is retired there for good.
   */
  copyInto(to: AllNotebooks): Promise<void>;
  readonly home: HomeHandle;
  notebook(id: NotebookID): NotebookHandle;
};

/**
 * Where a notebook goes in a database that retired its ID: the same place every time, so copying
 * again finds the copy made before and adds only what it lacks.
 */
function unretired(id: NotebookID, retired: ReadonlySet<NotebookID>): NotebookID {
  let next = id;
  while (retired.has(next)) next = DatabaseIDSchema.parse(`${next}-copy`);
  return next;
}

export function openAllNotebooks(open: NotebookOpeners, target: DataTarget): AllNotebooks {
  const home = open.home(target);
  const opened = new Map<NotebookID, NotebookHandle>();
  function notebook(notebookID: NotebookID): NotebookHandle {
    let db = opened.get(notebookID);
    if (!db) {
      db = open.notebook({ target, notebookID });
      opened.set(notebookID, db);
    }
    return db;
  }
  const listed = async () => (await home.query.notebooks()).map(({ id }) => id);

  return {
    home,
    notebook,
    async sync() {
      // Home first, so the list includes notebooks other devices added.
      await home.sync();
      await Promise.all((await listed()).map((id) => notebook(id).sync()));
    },
    async close() {
      await Promise.all([home.close(), ...Array.from(opened.values(), (db) => db.close())]);
    },
    async destroy() {
      // Deleted notebooks too: a device may not have heard of the deletion before now.
      const ids = [...(await listed()), ...(await home.query.deletedNotebooks())];
      await Promise.all(ids.map((id) => notebook(id).destroy()));
      await home.destroy();
    },
    async isEmpty() {
      // Until Home holds a record, the first notebook is the only one.
      return (await home.query.isEmpty()) && (await notebook(FIRST_NOTEBOOK).query.isEmpty());
    },
    async copyInto(to) {
      // What `to` has deleted is known only once its list is heard, and the first notebook, which
      // every device has, may be among it.
      if (to.home.status !== undefined) await to.home.sync();
      const retired = new Set(await to.home.query.deletedNotebooks());
      await to.home.mutate.addMissing(
        (await home.query.everyListing()).filter(({ id }) => !retired.has(id)),
      );
      for (const { id, name } of await home.query.notebooks()) {
        const copyID = unretired(id, retired);
        if (copyID !== id) await to.home.mutate.addMissing([{ id: copyID, name }]);
        await to.notebook(copyID).mutate.addMissing(await notebook(id).query.everyRecord());
      }
    },
  };
}
