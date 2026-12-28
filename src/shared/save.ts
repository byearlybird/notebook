import { atom } from "nanostores";

export const $saveFailed = atom(false);

export function save(write: Promise<unknown>): void {
  void write.catch((error: unknown) => {
    console.error("Could not save a change on this device", error);
    $saveFailed.set(true);
  });
}
