import { expect, test } from "vite-plus/test";
import { readCapped } from "../src/calendar/read-capped";

/** A response whose body arrives in these chunks, counting how many were asked for. */
function chunked(chunks: string[]) {
  const sent = { count: 0 };
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[sent.count++];
      if (chunk === undefined) controller.close();
      else controller.enqueue(new TextEncoder().encode(chunk));
    },
  });
  return { response: new Response(body), sent };
}

test("a body within the cap is read whole, across chunks that split a character", async () => {
  const bytes = new TextEncoder().encode("café");
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, 4));
      controller.enqueue(bytes.slice(4));
      controller.close();
    },
  });
  expect(await readCapped(new Response(body), bytes.byteLength)).toBe("café");
  expect(await readCapped(new Response(null, { status: 204 }), 10)).toBe("");
});

test("a body past the cap is refused, and the rest of it is not read", async () => {
  const { response, sent } = chunked(Array.from({ length: 100 }, () => "x".repeat(10)));
  expect(await readCapped(response, 25)).toBeUndefined();
  expect(sent.count).toBeLessThan(10);
});
