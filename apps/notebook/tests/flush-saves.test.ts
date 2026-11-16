import { flushSaves, save } from "@studio/app";
import { expect, test, vi } from "vite-plus/test";

test("flushSaves waits for the writes in flight, and for one a finishing write begins", async () => {
  let finishFirst = () => {};
  let finishSecond = () => {};
  const first = new Promise<void>((resolve) => (finishFirst = resolve));
  const second = new Promise<void>((resolve) => (finishSecond = resolve));
  save(first.then(() => save(second)));

  let flushed = false;
  const flushing = flushSaves().then(() => {
    flushed = true;
  });

  finishFirst();
  await new Promise((resolve) => setTimeout(resolve));
  expect(flushed).toBe(false);

  finishSecond();
  await flushing;
  expect(flushed).toBe(true);
});

test("flushSaves settles when a write fails, so a failed save never keeps the app from quitting", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  save(Promise.reject(new Error("disk full")));

  await expect(flushSaves()).resolves.toBeUndefined();
  expect(logged).toHaveBeenCalledOnce();
  logged.mockRestore();
});
