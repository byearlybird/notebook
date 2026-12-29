import { createClient } from "@byearlybird/starling-client/worker";
import { memoryWorker } from "@byearlybird/starling-client/worker/memory";
import { memory, open } from "@byearlybird/starling-db";
import type { SyncRequest } from "@byearlybird/starling-db";
import { expect, test } from "bun:test";
import { databases } from "../src/db";
import { dayKey } from "./testing";

// How a field is encrypted is the client's, tested there. This is which fields the notebook lists.

test("the server never sees what a person wrote", async () => {
  const sent: string[] = [];
  const server = await open("server", { adapter: memory() });
  const synced = {
    fieldKey: btoa("\x01".repeat(32)),
    sync: { url: "https://starling.test" },
  };
  const client = createClient(databases, {
    worker: () => memoryWorker(databases),
    fetch: async (_url, { body }) => {
      sent.push(body);
      return Response.json(
        await server.use((held) => held.answerSync(JSON.parse(body) as SyncRequest)),
      );
    },
    open: {
      home: () => ({ ...synced, file: "home" }),
      notebook: () => ({ ...synced, file: "notebook" }),
    },
  });
  const home = client.open("home");
  const notebook = client.open("notebook");

  await home.mutate.addNotebook("n", "Therapy");
  await notebook.mutate.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "note", text: "met Grace", status: null },
    parentId: null,
  });
  await notebook.mutate.addHabit({ name: "Meds", icon: "pill" });
  const recap = {
    weekStart: dayKey("2026-08-31"),
    summary: "A hard week",
    generatedAt: "2026-09-07T00:00:00Z",
    collapsed: false,
  };
  await notebook.mutate.addMissing([
    { collection: "recaps", records: [{ id: "r", values: recap }] },
  ]);
  await notebook.mutate.addCalendarAccount(
    { provider: "icloud", username: "ada", appPassword: "hunter2" },
    {
      addresses: ["ada@example.com"],
      calendars: [{ url: "https://caldav.test/secret", title: "Family" }],
    },
  );
  await home.sync();
  await notebook.sync();

  const seen = sent.join();
  expect(seen).toContain("2026-09-01");
  expect(seen).not.toMatch(
    /Therapy|met Grace|Meds|pill|A hard week|icloud|"ada"|hunter2|ada@example|caldav\.test|Family/,
  );
});
