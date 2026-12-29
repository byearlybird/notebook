import { createAccountKey } from "@byearlybird/starling-client";
import { memory, open } from "@byearlybird/starling-db";
import type { SyncRequest } from "@byearlybird/starling-db";
import { expect, spyOn, test } from "bun:test";
import { newNotebookID } from "../src/libs/notebooks/notebook-list";
import { createTestClient, dayKey } from "./testing";

// How a field is encrypted is the client's, tested there. This is which fields the notebook lists.

test("the server never sees what a person wrote", async () => {
  const sent: string[] = [];
  const files = memory();
  const starling = async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url.includes("/auth/")) {
      return Response.json({
        user: { id: "u", email: "user@example.com", createdAtMs: 0 },
        wrappedKey: "A".repeat(80),
        token: "token",
        expiresAtMs: 0,
      });
    }
    const body = await request.text();
    sent.push(body);
    const db = await open(encodeURIComponent(request.url), { adapter: files });
    try {
      return Response.json(
        await db.use((held) => held.answerSync(JSON.parse(body) as SyncRequest)),
      );
    } finally {
      await db.close();
    }
  };
  using _ = spyOn(globalThis, "fetch").mockImplementation(starling);

  const { client, account } = createTestClient();
  await account.signUp(
    "user@example.com",
    await createAccountKey({ email: "user@example.com", password: "a long password" }),
  );
  const id = newNotebookID();
  const home = client.open("home");
  const notebook = client.open("notebook", id);

  await home.mutate.addNotebook(id, "Therapy");
  await notebook.mutate.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "note", text: "met Grace", status: null },
    parentId: null,
  });
  await notebook.mutate.addHabit({ name: "Meds", icon: "pill" });
  await notebook.mutate.saveRecap(dayKey("2026-08-31"), "A hard week", "2026-09-07T00:00:00Z");
  await notebook.mutate.addCalendarAccount(
    { provider: "icloud", username: "ada", appPassword: "hunter2" },
    {
      addresses: ["ada@example.com"],
      calendars: [{ url: "https://caldav.test/secret", title: "Family" }],
    },
  );
  await home.sync();
  await notebook.sync();
  await Promise.all([home.close(), notebook.close()]);

  const seen = sent.join();
  expect(seen).toContain("2026-09-01");
  expect(seen).toContain("2026-08-31");
  expect(seen).not.toMatch(
    /Therapy|met Grace|Meds|pill|A hard week|icloud|"ada"|hunter2|ada@example|caldav\.test|Family/,
  );
});
