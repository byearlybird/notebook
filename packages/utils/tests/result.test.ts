import { expect, test } from "vite-plus/test";
import { absurd, Err, Ok, type Result } from "../src/result.ts";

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

function half(n: number): Result<number, string> {
  return n % 2 === 0 ? Ok(n / 2) : Err("odd");
}

test("Ok and Err carry a value or an error, told apart by ok", () => {
  expect(half(4)).toEqual({ ok: true, value: 2 });
  expect(half(3)).toEqual({ ok: false, error: "odd" });
});

test("absurd throws on a case the types said was impossible", () => {
  expect(area({ kind: "square", side: 3 })).toBe(9);
  expect(() => area({ kind: "triangle" } as unknown as Shape)).toThrow(
    'Unhandled case: {"kind":"triangle"}',
  );
});
