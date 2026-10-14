import { expect, test } from "vite-plus/test";
import { coalesceAsync } from "../src/timing.ts";

test("coalesceAsync exposes task failures to its caller", async () => {
  const task = coalesceAsync(async () => {
    throw new Error("failed");
  });

  await expect(task.run()).rejects.toThrow("failed");
});

test("coalesceAsync chains a requested rerun onto the active promise", async () => {
  let release: (() => void) | undefined;
  let runs = 0;
  const task = coalesceAsync(async () => {
    runs += 1;
    if (runs === 1) await new Promise<void>((resolve) => (release = resolve));
  });

  const active = task.run();
  expect(task.run()).toBe(active);
  release?.();
  await active;

  expect(runs).toBe(2);
});
