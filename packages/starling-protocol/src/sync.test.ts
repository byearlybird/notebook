import { describeParseError } from "@studio/utils";
import { expect, test } from "vite-plus/test";
import { MAX_PUSH_BYTES, parsePullPage, parsePush } from "./sync";
import { version } from "./test-utils";

const write = (label: string, payload = "ciphertext") => ({
  kind: "write",
  label,
  base: 0,
  format: 1,
  keyID: "key-1",
  payload,
});
const push = (records: unknown[]) => ({ deviceID: "d", mutationID: 1, epoch: 1, records });
const refusal = (body: Record<string, unknown>) => {
  const result = parsePush(body);
  return result.ok ? undefined : describeParseError(result.error);
};

test("a push names each record once, encrypted, within the push's size", () => {
  expect(parsePush(push([write("a"), { kind: "check", label: "b", base: 3 }])).ok).toBe(true);
  expect(refusal(push([]))).toBe("Invalid pushed records");
  expect(refusal(push([write("a"), { kind: "check", label: "a", base: 0 }]))).toMatch(
    "name a record twice",
  );
  const { keyID: _, ...plaintext } = write("a");
  expect(refusal(push([plaintext]))).toMatch("must be encrypted");
  expect(refusal(push([write("not a label!")]))).toBe("Invalid record label");
  const big = "x".repeat(1 << 20);
  const many = Array.from({ length: MAX_PUSH_BYTES / big.length + 1 }, (_, i) =>
    write(`r${i}`, big),
  );
  expect(refusal(push(many))).toMatch("A push can be at most");
});

test("a page must start where the pull asked and follow versions to its cursor", () => {
  const record = (version: number) => ({
    label: `r${version}`,
    version,
    deviceID: "d",
    mutationID: 1,
    epoch: 1,
    format: 1,
    keyID: "key-1",
    payload: "ciphertext",
  });
  const page = (records: unknown[], fields: Record<string, unknown> = {}) => ({
    from: 2,
    cursor: 4,
    hasMore: false,
    epoch: 1,
    acknowledged: 0,
    records,
    ...fields,
  });
  expect(parsePullPage(page([record(3), record(4)]), { after: version(2) }).ok).toBe(true);
  expect(parsePullPage(page([record(3), record(4)]), { after: version(1) }).ok).toBe(false);
  expect(parsePullPage(page([record(4), record(3)]), { after: version(2) }).ok).toBe(false);
  expect(parsePullPage(page([record(2), record(4)]), { after: version(2) }).ok).toBe(false);
  expect(parsePullPage(page([record(3)]), { after: version(2) }).ok).toBe(false);
  expect(parsePullPage(page([], { cursor: 2 }), { after: version(2) }).ok).toBe(true);
});
