// @vitest-environment happy-dom
import { databaseID, spaceID } from "@byearlybird/starling-protocol/test-utils";
import { generateSecret, importSecret } from "@starlingdb/core";
import { expect, test, vi } from "vite-plus/test";
import { connect, hearRefusedSyncs } from "./account";
import { LOCAL } from "./account-data";

const server = { url: "https://app.example.com/api/", fetch: vi.fn<typeof fetch>() };

test("a signed-out or unsynced file opens with no sync, and an account's own file syncs its database", async () => {
  const { openOptions } = connect({ name: "app", server });
  const file = { file: "notes", database: databaseID("work") };
  const secret = await importSecret(generateSecret());
  const ada = spaceID("space-ada");

  expect(openOptions(LOCAL, file)).toEqual({ file: "notes.starling" });
  expect(openOptions({ kind: "account-unsynced", spaceID: ada }, file)).toEqual({
    file: "notes-space-ada.starling",
  });
  const url = "https://app.example.com/api/database/sync?space=space-ada&database=work";
  expect(openOptions({ kind: "account-syncing", spaceID: ada, secret }, file)).toEqual({
    file: "notes-space-ada.starling",
    secret,
    sync: { url, pollMs: 5_000 },
  });
  expect(
    openOptions({ kind: "account-syncing", spaceID: ada, secret }, { ...file, syncs: "on-demand" })
      .sync,
  ).toEqual({ url });
});

test("a device keeps the name that stamps its writes", () => {
  const first = connect({ name: "kept", server }).device;
  expect(connect({ name: "kept", server }).device).toBe(first);
  expect(localStorage.getItem("kept:device")).toBe(first);
  expect(connect({ name: "other", server }).device).not.toBe(first);
});

test("only a sync the server answers 401 tells of a refused session", async () => {
  const answers = [new Response(null, { status: 200 }), new Response(null, { status: 401 })];
  const syncs = hearRefusedSyncs(async () => answers.shift()!);
  const refused = vi.fn();
  const stop = syncs.onSessionRefused(refused);

  expect((await syncs.fetch("https://app.example.com/api/database/sync")).status).toBe(200);
  expect(refused).not.toHaveBeenCalled();
  expect((await syncs.fetch("https://app.example.com/api/database/sync")).status).toBe(401);
  expect(refused).toHaveBeenCalledOnce();
  stop();
});
