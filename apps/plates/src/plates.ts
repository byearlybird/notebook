import { createContext, use } from "react";
import { useDatabase, useQuery } from "./client";
import type { DataTarget } from "@studio/app/account-data";

/**
 * The file the app reads and writes, set by `App` once the session has said which it is: the
 * local one, or the signed-in account's (`accountData` in `@studio/app`).
 */
export const PlatesTargetContext = createContext<DataTarget | null>(null);

function usePlatesTarget(): DataTarget {
  const target = use(PlatesTargetContext);
  if (!target) throw new Error("The meals need App's PlatesTargetContext above them");
  return target;
}

/** The database, for its mutators and one-off reads. */
export function usePlates() {
  return useDatabase(["plates", usePlatesTarget()]);
}

/** Every meal, newest first, loaded again after every write and sync. */
export function useMeals() {
  return useQuery(["plates", usePlatesTarget()], "meals");
}
