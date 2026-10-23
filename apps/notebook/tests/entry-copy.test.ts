import { expect, test } from "vite-plus/test";
import { copiedText } from "../src/editor/entry-copy.ts";

const leaf = (text: string) => ({ text, children: [] });

test("an entry without children copies as its text alone", () => {
  expect(copiedText("Buy milk\nand eggs", [])).toBe("Buy milk\nand eggs");
});

test("an entry with children copies as a nested Markdown list", () => {
  const children = [{ text: "Book flights", children: [leaf("Window seat")] }, leaf("Pack")];

  expect(copiedText("Plan the trip", children)).toBe(
    ["- Plan the trip", "  - Book flights", "    - Window seat", "  - Pack"].join("\n"),
  );
});

test("a multi-line entry in a list stays one item", () => {
  expect(copiedText("Trip\nin May", [leaf("Hotel\nnear the beach")])).toBe(
    ["- Trip", "  in May", "  - Hotel", "    near the beach"].join("\n"),
  );
});
