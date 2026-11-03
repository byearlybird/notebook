import { Err, Ok } from "@studio/utils";
import type { Result } from "@studio/utils";

/** How much of a body `readCapped` reads before asking `accepts` whether to read the rest. */
export const HEAD_CHARS = 64;

type ReadCap = {
  maxBytes: number;
  /** Names what was fetched in the errors. */
  noun: string;
  /**
   * Whether a body that starts with `head` is worth reading on, asked once,
   * after its first `HEAD_CHARS` characters (or all of a shorter one), so a
   * link to the wrong kind of file stops before most of it downloads.
   */
  accepts?: { test: (head: string) => boolean; error: string };
};

/**
 * A response's text, read only up to `maxBytes`. Counted as it streams, since
 * a streamed response has no Content-Length to check first.
 */
export async function readCapped(
  response: Response,
  { maxBytes, noun, accepts }: ReadCap,
): Promise<Result<string, string>> {
  // A 204 or 205 is ok and has no body, which is the empty text
  if (response.body === null) {
    return accepts && !accepts.test("") ? Err(accepts.error) : Ok("");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  let headChecked = false;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch {
      // The fetch's timeout also aborts the body, and a connection can drop mid-page
      return Err(`That ${noun} didn't finish loading`);
    }
    if (chunk.done) {
      text += decoder.decode();
      if (accepts && !headChecked && !accepts.test(text)) return Err(accepts.error);
      return Ok(text);
    }
    bytes += chunk.value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      return Err(`That ${noun} is too large`);
    }
    text += decoder.decode(chunk.value, { stream: true });
    if (accepts && !headChecked && text.length >= HEAD_CHARS) {
      if (!accepts.test(text.slice(0, HEAD_CHARS))) {
        await reader.cancel();
        return Err(accepts.error);
      }
      headChecked = true;
    }
  }
}
