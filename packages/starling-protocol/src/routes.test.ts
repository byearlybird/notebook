import { expect, test } from "vite-plus/test";
import { relayPath } from "./routes";

test("every route is below relay/, and a base path only goes in front", () => {
  expect(relayPath()).toBe("/relay/");
  expect(relayPath("/")).toBe("/relay/");
  expect(relayPath("/sync")).toBe("/sync/relay/");
  expect(relayPath("/sync/")).toBe("/sync/relay/");
  expect(relayPath("/api/v1")).toBe("/api/v1/relay/");
  expect(() => relayPath("sync")).toThrow('must start with "/"');
});
