import { expect, test } from "vite-plus/test";
import { absurd } from "../src/result.ts";

type Shape =
  | { readonly kind: "circle"; readonly r: number }
  | { readonly kind: "square"; readonly side: number };

function area(shape: Shape): number {
  switch (shape.kind) {
    case "circle":
      return Math.PI * shape.r ** 2;
    case "square":
      return shape.side ** 2;
    default:
      return absurd(shape);
  }
}

test("absurd throws on a case the types said was impossible", () => {
  expect(area({ kind: "square", side: 3 })).toBe(9);
  expect(() => area({ kind: "triangle" } as unknown as Shape)).toThrow(
    'Unhandled case: {"kind":"triangle"}',
  );
});
