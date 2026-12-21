import { expect, test } from "vite-plus/test";
import { descendantText, parseXml } from "../src/libs/calendar/xml";

test("a DOCTYPE is skipped and a > inside a quoted attribute stays inside it", () => {
  const root = parseXml(`<?xml version="1.0"?>
<!DOCTYPE multistatus>
<!-- a comment -->
<d:multistatus xmlns:d="DAV:"><d:comp name="a>b" other='c'><d:href>/x/</d:href></d:comp></d:multistatus>`);
  if (!root.ok) throw new Error("unreadable");
  expect(root.value.name).toBe("multistatus");
  const [comp] = root.value.children;
  expect(comp?.attributes).toEqual({ name: "a>b", other: "c" });
  expect(descendantText(root.value, "href")).toBe("/x/");
});

test("unbalanced tags and unknown entities are refused", () => {
  expect(parseXml("<a><b></a>").ok).toBe(false);
  expect(parseXml("<a>&nbsp;</a>").ok).toBe(false);
  expect(parseXml(`<a name="unclosed></a>`).ok).toBe(false);
});
