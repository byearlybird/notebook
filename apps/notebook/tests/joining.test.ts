import { LOCAL } from "@byearlybird/starling-client";
import type { DataTarget } from "@byearlybird/starling-client";
import { createClient } from "@byearlybird/starling-client/worker";
import type { OpenOptions } from "@byearlybird/starling-client/worker";
import { memoryWorker } from "@byearlybird/starling-client/worker/memory";
import { memory, open } from "@byearlybird/starling-db";
import type { SyncRequest } from "@byearlybird/starling-db";
import { expect, test } from "bun:test";
import { databases } from "../src/db";
import { setFieldKey } from "../src/libs/encryption";
import { homeOf, notebookOf, openAllNotebooks } from "../src/notebooks/all-notebooks";
import type { NotebookOpeners, NotebookRef } from "../src/notebooks/all-notebooks";
import { FIRST_NOTEBOOK, HOME_DATABASE, newNotebookID } from "../src/notebooks/notebook-list";
import { dayKey } from "./testing";

// Signing in is Starling's, tested there. This is the notebook's part of it, run through the
// database's client as the page runs it.

// The page sends the worker its account's key (client.ts).
const fieldKey = btoa("\x01".repeat(32));
setFieldKey(fieldKey);
const ACCOUNT: DataTarget = { kind: "account", userId: "ada", fieldKey };

/** Answers syncs as Starling does, with a database for each URL. */
function createServer() {
  const files = memory();
  return async (url: string, init: { body: string }): Promise<Response> => {
    const db = await open(url, { adapter: files });
    try {
      return Response.json(
        await db.use((held) => held.answerSync(JSON.parse(init.body) as SyncRequest)),
      );
    } finally {
      await db.close();
    }
  };
}

function createDevice(fetch = createServer()): NotebookOpeners {
  const options = (target: DataTarget, database: string): OpenOptions =>
    target.kind === "local"
      ? { file: `${database}-local` }
      : {
          file: `${database}-${target.userId}`,
          sync: { url: `https://starling.test/${database}` },
        };
  const home = (target: DataTarget) => options(target, HOME_DATABASE);
  const notebook = ({ target, notebookID }: NotebookRef) => options(target, notebookID);
  const client = createClient(databases, {
    worker: () => memoryWorker(databases),
    fetch,
    open: { home, notebook, accountHome: home, accountNotebook: notebook },
  });
  return {
    home: (target) => client.open(...homeOf(target)),
    notebook: (ref) => client.open(...notebookOf(ref)),
  };
}

const join = (device: NotebookOpeners) =>
  openAllNotebooks(device, LOCAL).copyInto(openAllNotebooks(device, ACCOUNT));

const span = { first: dayKey("2026-09-01"), last: dayKey("2026-09-01") };

test("what a device wrote signed out reaches the account's other devices, every notebook under its own ID", async () => {
  const server = createServer();
  const device = createDevice(server);
  const first = device.notebook({ target: LOCAL, notebookID: FIRST_NOTEBOOK });
  await first.mutate.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "task", text: "milk", status: "incomplete" },
    parentId: null,
  });
  await first.mutate.addHabit({ name: "Read", icon: "book" });
  const workID = newNotebookID();
  await device.home(LOCAL).mutate.addNotebook(workID, "Work");
  await device.notebook({ target: LOCAL, notebookID: workID }).mutate.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "note", text: "standup", status: null },
    parentId: null,
  });
  const written = await first.query.homeRows(span);

  await join(device);

  const phone = createDevice(server);
  await openAllNotebooks(phone, ACCOUNT).sync();
  expect(await phone.home(ACCOUNT).query.notebooks()).toMatchObject([
    { id: FIRST_NOTEBOOK, name: "Notebook" },
    { id: workID, name: "Work" },
  ]);
  const synced = phone.notebook({ target: ACCOUNT, notebookID: FIRST_NOTEBOOK });
  expect(await synced.query.homeRows(span)).toEqual(written);
  expect(await synced.query.habits()).toMatchObject([{ name: "Read" }]);
  const work = phone.notebook({ target: ACCOUNT, notebookID: workID });
  expect(JSON.stringify(await work.query.homeRows(span))).toContain("standup");
});

test("a notebook the account deleted joins it as one new notebook, even if joining runs twice", async () => {
  const server = createServer();
  const laptop = createDevice(server);
  const laptopHome = laptop.home(ACCOUNT);
  await laptopHome.mutate.addNotebook(newNotebookID(), "Work");
  await laptopHome.mutate.deleteNotebook(FIRST_NOTEBOOK);
  await laptopHome.sync();

  // This device hears of the deletion only as it joins.
  const device = createDevice(server);
  await device
    .notebook({ target: LOCAL, notebookID: FIRST_NOTEBOOK })
    .mutate.addHabit({ name: "Read", icon: "book" });
  await join(device);
  // As a sign-in that stopped partway does, when it starts again.
  await join(device);

  const listed = await device.home(ACCOUNT).query.notebooks();
  expect(listed.map(({ name }) => name)).toEqual(["Notebook", "Work"]);
  const copyID = listed[0]!.id;
  expect(copyID).not.toBe(FIRST_NOTEBOOK);
  const copy = device.notebook({ target: ACCOUNT, notebookID: copyID });
  expect(await copy.query.habits()).toMatchObject([{ name: "Read" }]);
});

test("a device with nothing written adds no notebook to an account that deleted the first", async () => {
  const server = createServer();
  const laptopHome = createDevice(server).home(ACCOUNT);
  await laptopHome.mutate.addNotebook(newNotebookID(), "Work");
  await laptopHome.mutate.deleteNotebook(FIRST_NOTEBOOK);
  await laptopHome.sync();

  const device = createDevice(server);
  await join(device);

  const listed = await device.home(ACCOUNT).query.notebooks();
  expect(listed.map(({ name }) => name)).toEqual(["Work"]);
});

test("deleting a device's data deletes every notebook it holds", async () => {
  const device = createDevice();
  const workID = newNotebookID();
  await device.home(LOCAL).mutate.addNotebook(workID, "Work");
  const work = { target: LOCAL, notebookID: workID };
  await device.notebook(work).mutate.addHabit({ name: "Read", icon: "book" });

  await openAllNotebooks(device, LOCAL).destroy();

  expect((await device.home(LOCAL).query.notebooks()).map(({ id }) => id)).toEqual([
    FIRST_NOTEBOOK,
  ]);
  expect(await device.notebook(work).query.isEmpty()).toBe(true);
});
