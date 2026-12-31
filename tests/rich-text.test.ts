import { expect, test } from "bun:test";
import { joinText, piecesOf, richText, sliceText, trimText } from "../src/libs/entries/rich-text";
import type { RichText } from "../src/libs/entries/rich-text";

const mixed = richText([
  { text: "  buy " },
  { text: "oat", bold: true },
  { text: " milk\n", bold: true, italic: true },
  { text: "today ", strikethrough: true },
]);

test("cut anywhere and joined again, text reads and looks as it did", () => {
  for (let offset = 0; offset <= mixed.text.length; offset += 1) {
    const before = sliceText(mixed, 0, offset);
    const after = sliceText(mixed, offset);

    expect(before.text).toBe(mixed.text.slice(0, offset));
    expect(after.text).toBe(mixed.text.slice(offset));
    expect(joinText(before, after)).toEqual(mixed);
  }
});

test("trimming takes blank space off the ends and leaves the formatting", () => {
  expect(trimText(mixed)).toEqual(
    richText([
      { text: "buy " },
      { text: "oat", bold: true },
      { text: " milk\n", bold: true, italic: true },
      { text: "today", strikethrough: true },
    ]),
  );
  expect(trimText({ text: "  " }).text).toBe("");
});

test("neighbours that look the same are one piece, and plain text has none", () => {
  const bold = richText([{ text: "a", bold: true }, { text: "" }, { text: "b", bold: true }]);
  expect(bold.pieces).toEqual([{ text: "ab", bold: true }]);
  expect(richText([{ text: "a" }, { text: "b" }])).toEqual({ text: "ab" });
});

test("pieces that no longer spell the text give way to it", () => {
  const editedElsewhere: RichText = { text: "buy milk", pieces: [{ text: "buy", bold: true }] };
  expect(piecesOf(editedElsewhere)).toEqual([{ text: "buy milk" }]);
});
