import type { Tx } from "@byearlybird/starling-db";
import { defineDatabase } from "@byearlybird/starling-client/worker";
import type { Handle, ReadTx } from "@byearlybird/starling-client/worker";

// The home database: the list of an account's notebooks, each a database of its own. Its queries and
// mutators run in the database's worker, so this file imports nothing of React or the page.

/** Also the name of the notebook's database in Starling. */
export type NotebookID = string;

/** Prefixed so that a notebook is recognizable among the databases in Starling. Older ones are bare UUIDs. */
export const newNotebookID = (): NotebookID => `notebook-${crypto.randomUUID()}`;

export type NotebookListing = { id: NotebookID; name: string };

type HomeSchema = { notebooks: Omit<NotebookListing, "id"> };

type HomeRead = ReadTx<HomeSchema>;
type HomeTx = Tx<HomeSchema>;

/** Neither listed nor deleted: StarlingDB refuses an insert under an ID that was ever used. */
function isUnused(tx: HomeRead, id: NotebookID): boolean {
  return !tx.get("notebooks", id) && !tx.deletedIds("notebooks").includes(id);
}

/** By name, so there is no order to keep. The ID orders two of one name the same way everywhere. */
function listNotebooks(tx: HomeRead): NotebookListing[] {
  return tx
    .query("notebooks")
    .map(({ id, values }) => ({ ...values, id }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function shownNotebook(
  listed: readonly NotebookListing[],
  wanted: NotebookID | null,
): NotebookListing | undefined {
  return listed.find(({ id }) => id === wanted) ?? listed[0];
}

function addNotebook(tx: HomeTx, id: NotebookID, name: string): void {
  tx.insert("notebooks", id, { name });
}

/** Lists the starter. Leaves one that is listed already as it is, as another tab may be first. */
function listStarter(tx: HomeTx, { id, name }: NotebookListing): void {
  if (isUnused(tx, id)) tx.insert("notebooks", id, { name });
}

/** The starter may be renamed before it's listed. */
function renameNotebook(tx: HomeTx, id: NotebookID, name: string): void {
  if (isUnused(tx, id)) tx.insert("notebooks", id, { name });
  else tx.update("notebooks", id, { name });
}

/** The last notebook stays: the app always has one open. */
function deleteNotebook(tx: HomeTx, id: NotebookID): void {
  if (!tx.get("notebooks", id)) return;
  if (tx.query("notebooks").length === 1) throw new Error("The last notebook can't be deleted");
  tx.delete("notebooks", id);
}

export const Home = defineDatabase<HomeSchema>()({
  privateFields: { notebooks: ["name"] },
  queries: {
    notebooks: listNotebooks,
    deletedNotebooks: (tx: HomeRead) => tx.deletedIds("notebooks"),
  },
  mutators: { addNotebook, listStarter, renameNotebook, deleteNotebook },
});

export type HomeHandle = Handle<typeof Home>;
