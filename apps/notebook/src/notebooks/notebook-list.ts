import type { Tx } from "@byearlybird/starling-db";
import { defineDatabase } from "@byearlybird/starling-client/worker";
import type { Handle, ReadTx } from "@byearlybird/starling-client/worker";
import * as z from "zod/mini";
import type { PrivateFields } from "../libs/encryption";

// The home database: the list of an account's notebooks, each a database of its own.
// Its queries and mutators run in the
// database's worker, so this file imports nothing of React or the page.

/** Names the notebook's database in Starling, which takes these characters and no more of them. */
export const NotebookIDSchema = z.string().check(z.regex(/^[a-z0-9_-]{1,64}$/));
export type NotebookID = z.infer<typeof NotebookIDSchema>;

export const newNotebookID = (): NotebookID => crypto.randomUUID();

/**
 * The notebook every account starts with, under the same ID on each device, so that devices which
 * have not synced yet write to the same one.
 */
export const FIRST_NOTEBOOK: NotebookID = "first";
const FIRST_NOTEBOOK_NAME = "Notebook";

export const HOME_DATABASE = "home";

export type NotebookListing = { id: NotebookID; name: string };

type HomeSchema = { notebooks: Omit<NotebookListing, "id"> };
export const HOME_PRIVATE_FIELDS = {
  notebooks: ["name"],
} as const satisfies PrivateFields<HomeSchema>;

type HomeRead = ReadTx<HomeSchema>;
type HomeTx = Tx<HomeSchema>;

/** Neither listed nor deleted: StarlingDB refuses an insert under an ID that was ever used. */
function isUnused(tx: HomeRead, id: NotebookID): boolean {
  return !tx.get("notebooks", id) && !tx.deletedIds("notebooks").includes(id);
}

/**
 * In order, with the first notebook until it is deleted. The first is listed before it has a
 * record: writing a default record on a device that has not synced yet would overwrite a name
 * given on another.
 */
function listNotebooks(tx: HomeRead): NotebookListing[] {
  const listed: NotebookListing[] = tx
    .query("notebooks")
    .map(({ id, values }) => ({ ...values, id }));
  if (isUnused(tx, FIRST_NOTEBOOK)) listed.push({ id: FIRST_NOTEBOOK, name: FIRST_NOTEBOOK_NAME });
  // By name, so there is no order to keep; the ID orders two of one name the same way everywhere.
  return listed.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function shownNotebook(
  listed: readonly NotebookListing[],
  wanted: NotebookID,
): NotebookListing | undefined {
  return listed.find(({ id }) => id === wanted) ?? listed[0];
}

/** Writes the first notebook's record, which `listNotebooks` shows before there is one. */
function ensureRecord(tx: HomeTx, listing: NotebookListing): void {
  if (isUnused(tx, listing.id)) tx.insert("notebooks", listing.id, { name: listing.name });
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
  return listNotebooks(tx).filter(({ id }) => tx.get("notebooks", id) !== undefined);
}

/** Leaves what the database holds as it is, so copying twice adds nothing. */
function addMissing(tx: HomeTx, listings: readonly NotebookListing[]): void {
  for (const { id, name } of listings) if (isUnused(tx, id)) tx.insert("notebooks", id, { name });
}

export const Home = defineDatabase<HomeSchema>()({
  queries: {
    notebooks: listNotebooks,
    deletedNotebooks: (tx: HomeRead) => tx.deletedIds("notebooks"),
    everyListing,
  },
  mutators: { addNotebook, renameNotebook, deleteNotebook, replaceEmptyList, addMissing },
});

export type HomeHandle = Handle<typeof Home>;
