import { expect, test } from "bun:test";
import { richText } from "../src/libs/entries/rich-text";
import type { RichText } from "../src/libs/entries/rich-text";
import { readMarkdown, toMarkdown } from "../src/libs/entries/text-markdown";

const bold = true;
const italic = true;
const strikethrough = true;

test("formatted text is written as Markdown, and read back as it was", () => {
  const samples: [RichText, string][] = [
    [{ text: "buy milk" }, "buy milk"],
    [richText([{ text: "buy " }, { text: "oat milk", bold }]), "buy **oat milk**"],
    [richText([{ text: "un" }, { text: "believ", bold }, { text: "able" }]), "un**believ**able"],
    [
      richText([
        { text: "all", bold, italic, strikethrough },
        { text: ", " },
        { text: "done", strikethrough },
      ]),
      "***~~all~~***, ~~done~~",
    ],
    [
      richText([
        { text: "a big ", bold },
        { text: "red", bold, italic },
        { text: " dog", bold },
      ]),
      "**a big *red* dog**",
    ],
    [
      richText([
        { text: "very ", italic },
        { text: "good", italic, bold },
      ]),
      "*very **good***",
    ],
  ];
  for (const [text, markdown] of samples) {
    expect(toMarkdown(text)).toBe(markdown);
    expect(readMarkdown(markdown)).toEqual(text.pieces ? text : { text: text.text });
  }
});

test("blank space at the edge of formatted text is left outside it", () => {
  expect(toMarkdown(richText([{ text: " oat ", bold }, { text: "milk" }]))).toBe(" **oat** milk");
  expect(toMarkdown(richText([{ text: "a" }, { text: "  ", bold }, { text: "b" }]))).toBe("a  b");
});

test("stars and tildes that format nothing stay as pasted", () => {
  for (const line of [
    "2*3*4",
    "2 * 3 * 4",
    "* a *",
    "**",
    "a ~~ b ~~",
    "f(*args, **kwargs)",
    "~5 ~6",
  ]) {
    expect(readMarkdown(line)).toEqual({ text: line });
  }
});
