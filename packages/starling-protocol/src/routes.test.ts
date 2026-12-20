import { expect, test } from "vite-plus/test";
import { parseSyncQuery, syncQuery } from "./routes";

test("a sync's query names the space and database the server reads back", () => {
  const named = { spaceID: "space-1", database: "notes" };
  expect(syncQuery(named).toString()).toBe("space=space-1&database=notes");
  expect(parseSyncQuery(syncQuery(named))).toEqual({ ok: true, value: named });
});
