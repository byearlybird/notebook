import { parseDatabaseID } from "@byearlybird/starling-protocol/ids";
import type { DatabaseID } from "@byearlybird/starling-protocol/ids";
import type { Tx } from "@starlingdb/core";
import { defineDatabase } from "@starlingdb/worker";
import { orThrow } from "@studio/utils";
import type { Handle, ReadTx } from "@starlingdb/worker";

// The home database: the list of an account's notebooks, each a database of its own
// (docs/adr/0010-a-space-holds-several-databases.md). Its queries and mutators run in the
// database's worker, so this file imports nothing of React or the page.

/** A notebook's ID is the ID of its database on the server. */
export type NotebookID = DatabaseID;

/**
 * The notebook every account had before it could have several. Its file on each device is the one
 * that held the only notebook, so what a device holds carries over.
 */
export const FIRST_NOTEBOOK: NotebookID = orThrow(
  parseDatabaseID("first"),
  "The first notebook's ID",
);
const FIRST_NOTEBOOK_NAME = "Notebook";

/** The home database's own ID on the server. */
export const HOME_DATABASE: DatabaseID = orThrow(parseDatabaseID("home"), "The home database's ID");

export type NotebookListing = { id: NotebookID; name: string };

type HomeSchema = { notebooks: Omit<NotebookListing, "id"> };
type HomeRead = ReadTx<HomeSchema>;
type HomeTx = Tx<HomeSchema>;

/**
 * In order, with the first notebook until it is deleted. The first is listed before it has a
 * record: writing a default record on a device that has not synced yet would overwrite a name
 * given on another.
 */
function listNotebooks(tx: HomeRead): NotebookListing[] {
  const listed: NotebookListing[] = [];
  for (const { id, values } of tx.query("notebooks")) {
    const parsed = parseDatabaseID(id);
    if (parsed.ok) listed.push({ ...values, id: parsed.value });
  }
  if (tx.state("notebooks", FIRST_NOTEBOOK).kind === "absent")
    listed.push({ id: FIRST_NOTEBOOK, name: FIRST_NOTEBOOK_NAME });
  // By name, so there is no order to keep; the ID orders two of one name the same way everywhere.
  return listed.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** The one to show: the one opened last, while it is listed, or else the first listed. */
export function shownNotebook(
  listed: readonly NotebookListing[],
  wanted: NotebookID,
): NotebookListing | undefined {
  return listed.find(({ id }) => id === wanted) ?? listed[0];
}

function deletedNotebooks(tx: HomeRead): NotebookID[] {
  return tx.deletedIds("notebooks").flatMap((id) => {
    const parsed = parseDatabaseID(id);
    return parsed.ok ? [parsed.value] : [];
  });
}

/** Writes the first notebook's record, which `listNotebooks` shows before there is one. */
function ensureRecord(tx: HomeTx, listing: NotebookListing): void {
  if (tx.state("notebooks", listing.id).kind === "absent")
    tx.insert("notebooks", listing.id, { name: listing.name });
}

function addNotebook(tx: HomeTx, id: NotebookID, name: string): void {
  tx.insert("notebooks", id, { name });
}

function renameNotebook(tx: HomeTx, id: NotebookID, name: string): void {
  const listing = listNotebooks(tx).find((notebook) => notebook.id === id);
  if (!listing) throw new Error(`No notebook ${id} to rename`);
  ensureRecord(tx, listing);
  tx.update("notebooks", id, { name });
}

/** The last notebook stays: the app always has one open. */
function deleteNotebook(tx: HomeTx, id: NotebookID): void {
  const listed = listNotebooks(tx);
  const listing = listed.find((notebook) => notebook.id === id);
  if (!listing) return;
  if (listed.length === 1) throw new Error("The last notebook can't be deleted");
  ensureRecord(tx, listing);
  tx.delete("notebooks", id);
}

/**
 * Two devices that each delete a notebook before hearing of the other's deletion can leave none.
 * The app always has one open, so a new one takes their place. The first notebook's ID is retired.
 */
function replaceEmptyList(tx: HomeTx, id: NotebookID): void {
  if (listNotebooks(tx).length === 0) tx.insert("notebooks", id, { name: FIRST_NOTEBOOK_NAME });
}

function everyListing(tx: HomeRead): NotebookListing[] {
  return listNotebooks(tx).filter(({ id }) => tx.state("notebooks", id).kind === "live");
}

/** Leaves what the database holds as it is, so copying twice adds nothing. */
function addMissing(tx: HomeTx, listings: readonly NotebookListing[]): void {
  for (const { id, name } of listings)
    if (tx.state("notebooks", id).kind === "absent") tx.insert("notebooks", id, { name });
}

export const Home = defineDatabase<HomeSchema>()({
  queries: {
    notebooks: listNotebooks,
    deletedNotebooks,
    /** Holds nothing written, not even a deletion. */
    isEmpty: (tx: HomeRead) =>
      tx.query("notebooks", { limit: 1 }).length === 0 &&
      tx.deletedIds("notebooks", 1).length === 0,
    everyListing,
  },
  mutators: { addNotebook, renameNotebook, deleteNotebook, replaceEmptyList, addMissing },
});

export type HomeHandle = Handle<typeof Home>;
