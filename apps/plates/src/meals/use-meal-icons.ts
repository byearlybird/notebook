import { save } from "@studio/app";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePlatesSpace } from "../db";
import { namesWithoutIcons, pickMealIcons } from "./choose-meal-icon";
import type { Meal } from "./meal-schema";

function subscribeToOnline(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/**
 * Has an icon picked for every meal without one, in the background: one just
 * logged or renamed, those logged offline once the device is back online, and
 * those logged before icons, or on a device that hasn't them yet.
 */
export function useMealIcons(meals: readonly Meal[] | undefined): void {
  const space = usePlatesSpace();
  const online = useSyncExternalStore(subscribeToOnline, () => navigator.onLine);
  // Lowercased names asked about since the device was last offline. Each write of an icon
  // changes `meals` and runs the effect again, so without this a name still waiting, or one
  // that got no answer, would be asked about over and over. Going offline empties it, so
  // coming back asks again.
  const askedNames = useRef(new Set<string>());

  useEffect(() => {
    if (!online) {
      askedNames.current.clear();
      return;
    }
    if (!meals) return;
    const names = namesWithoutIcons(meals).filter(
      (name) => !askedNames.current.has(name.toLowerCase()),
    );
    if (names.length === 0) return;
    for (const name of names) askedNames.current.add(name.toLowerCase());
    save(pickMealIcons(space, meals, names));
  }, [meals, online, space]);
}
