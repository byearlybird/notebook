import { expect, test } from "bun:test";
import { findLinks } from "../src/libs/entries/entry-links";

const linked = (text: string) => findLinks(text).map(({ start, end }) => text.slice(start, end));

test("finds addresses with a scheme or www., and leaves bare names alone", () => {
  expect(linked("see https://example.com/menu and www.example.org")).toEqual([
    "https://example.com/menu",
    "www.example.org",
  ]);
  expect(linked("edit notes.md, mail ann@www.example.com, or go to example.com")).toEqual([]);
  expect(linked("http:// and www. and www.example")).toEqual([]);
});

test("leaves the sentence's punctuation out of the address", () => {
  expect(linked("Is it https://example.com/a?b=1, or (https://example.com/c)?")).toEqual([
    "https://example.com/a?b=1",
    "https://example.com/c",
  ]);
  expect(linked("https://en.wikipedia.org/wiki/Bee_(insect).")).toEqual([
    "https://en.wikipedia.org/wiki/Bee_(insect)",
  ]);
});

test("opens a www. address over https", () => {
  expect(findLinks("www.example.com/x")).toEqual([
    { start: 0, end: 17, url: "https://www.example.com/x" },
  ]);
});
