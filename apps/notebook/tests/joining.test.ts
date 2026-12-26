import { newDatabaseID } from "@studio/contract/ids";
import { createClientInMemory } from "@starlingdb/worker/memory";
import { dataFile, LOCAL } from "@byearlybird/starling-client";
import type { DataTarget } from "@byearlybird/starling-client";
import { accountData, memoryBinding } from "@byearlybird/starling-client/testing";
import { expect, test } from "vite-plus/test";
import { databases } from "../src/db";
import { setFieldKey } from "../src/libs/encryption";
import { homeOf, notebookOf, openAllNotebooks } from "../src/notebooks/all-notebooks";
import type { AllNotebooks, NotebookOpeners, NotebookRef } from "../src/notebooks/all-notebooks";
import { FIRST_NOTEBOOK } from "../src/notebooks/notebook-list";
import { dayKey } from "./testing";

// The file logic is Starling's, tested there. This is the notebook's part of it, run
// through the database's client as the page runs it.

// The page derives this from the secret and sends it to the worker (client.ts).
const fieldKey = new Uint8Array(32).fill(1);
setFieldKey(fieldKey);

const accountSecret = () =>
  crypto.subtle.importKey("raw", new Uint8Array(32).fill(2), "HKDF", false, ["deriveKey"]);

function setUp() {
  const home = (target: DataTarget) => ({ file: dataFile("notebook-home", target) });
  const notebook = ({ target, notebookID }: NotebookRef) => ({
    file: dataFile(`notebook-${notebookID}`, target),
  });
  const client = createClientInMemory(databases, {
    device: "test",
    open: { home, notebook, accountHome: home, accountNotebook: notebook },
  });
  const openers: NotebookOpeners = {
    home: (target) => client.open(...homeOf(target)),
    notebook: (ref) => client.open(...notebookOf(ref)),
  };
  const data = accountData<AllNotebooks>({
    open: (target) => openAllNotebooks(openers, target),
    isEmpty: (all) => all.isEmpty(),
    copy: (from, to) => from.copyInto(to),
    // Signed in, as the session leaves a device before it starts sync.
    binding: memoryBinding({
      account: { userID: "user-ada", email: "ada@example.com", spaceID: "ada" },
      key: null,
      spaceID: null,
    }),
    reload: () => {},
    onSessionRefused: () => () => {},
  });
  return { openers, data };
}

const span = { first: dayKey("2026-09-01"), last: dayKey("2026-09-01") };

test("what a device wrote signed out joins the account on signing in, every notebook under its own ID", async () => {
  const { openers, data } = setUp();
  const first = openers.notebook({ target: LOCAL, notebookID: FIRST_NOTEBOOK });
  await first.mutate.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "task", text: "milk", status: "incomplete" },
    parentId: null,
  });
  await first.mutate.addHabit({ name: "Read", icon: "book" });
  const workID = newDatabaseID();
  await openers.home(LOCAL).mutate.addNotebook(workID, "Work");
  await openers.notebook({ target: LOCAL, notebookID: workID }).mutate.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "note", text: "standup", status: null },
    parentId: null,
  });
  const writtenFirst = await first.query.homeRows(span);
  expect(await data.session.hasPendingChanges()).toBe(true);

  await data.start(await accountSecret(), "ada");

  const target = data.target!;
  const home = openers.home(target);
  expect(await home.query.notebooks()).toMatchObject([
    { id: FIRST_NOTEBOOK, name: "Notebook" },
    { id: workID, name: "Work" },
  ]);
  const accountFirst = openers.notebook({ target, notebookID: FIRST_NOTEBOOK });
  expect(await accountFirst.query.homeRows(span)).toEqual(writtenFirst);
  expect(await accountFirst.query.habits()).toMatchObject([{ name: "Read" }]);
  const work = openers.notebook({ target, notebookID: workID });
  expect(JSON.stringify(await work.query.homeRows(span))).toContain("standup");
  expect(await openers.home(LOCAL).query.isEmpty()).toBe(true);
  expect(
    await openers.notebook({ target: LOCAL, notebookID: FIRST_NOTEBOOK }).query.isEmpty(),
  ).toBe(true);
});

test("a notebook the account deleted joins it as a new notebook, as its ID is retired there", async () => {
  const { openers, data } = setUp();
  const account: DataTarget = { kind: "account-syncing", spaceID: "ada", fieldKey };
  const accountHome = openers.home(account);
  await accountHome.mutate.addNotebook(newDatabaseID(), "Work");
  await accountHome.mutate.deleteNotebook(FIRST_NOTEBOOK);
  await openers.notebook({ target: LOCAL, notebookID: FIRST_NOTEBOOK }).mutate.addHabit({
    name: "Read",
    icon: "book",
  });

  await data.start(await accountSecret(), "ada");

  const listed = await accountHome.query.notebooks();
  expect(listed.map(({ name }) => name)).toEqual(["Notebook", "Work"]);
  const copy = openers.notebook({ target: account, notebookID: listed[0]!.id });
  expect(listed[0]!.id).not.toBe(FIRST_NOTEBOOK);
  expect(await copy.query.habits()).toMatchObject([{ name: "Read" }]);
});

test("copying a notebook the account deleted twice makes one copy", async () => {
  const { openers } = setUp();
  const account: DataTarget = { kind: "account-syncing", spaceID: "ada", fieldKey };
  const accountHome = openers.home(account);
  await accountHome.mutate.addNotebook(newDatabaseID(), "Work");
  await accountHome.mutate.deleteNotebook(FIRST_NOTEBOOK);
  await openers.notebook({ target: LOCAL, notebookID: FIRST_NOTEBOOK }).mutate.addHabit({
    name: "Read",
    icon: "book",
  });
  const local = openAllNotebooks(openers, LOCAL);
  const joined = openAllNotebooks(openers, account);

  // As a sign-in that stopped partway does, when it starts again.
  await local.copyInto(joined);
  await local.copyInto(joined);

  const listed = await accountHome.query.notebooks();
  expect(listed.map(({ name }) => name)).toEqual(["Notebook", "Work"]);
  const copy = openers.notebook({ target: account, notebookID: listed[0]!.id });
  expect(await copy.query.habits()).toHaveLength(1);
});

test("a device with nothing written has nothing to join", async () => {
  const { data } = setUp();
  expect(await data.session.hasPendingChanges()).toBe(false);
});

test("deleting a device's data deletes every notebook it holds", async () => {
  const { openers, data } = setUp();
  const workID = newDatabaseID();
  await openers.home(LOCAL).mutate.addNotebook(workID, "Work");
  await openers.notebook({ target: LOCAL, notebookID: workID }).mutate.addHabit({
    name: "Read",
    icon: "book",
  });

  await data.session.delete();

  expect(await openers.home(LOCAL).query.isEmpty()).toBe(true);
  expect(await openers.notebook({ target: LOCAL, notebookID: workID }).query.isEmpty()).toBe(true);
});
