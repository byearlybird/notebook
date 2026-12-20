import { createContext, use } from "react";
import { useDatabase, useQuery } from "./client";
import type { DataTarget } from "@byearlybird/starling-client";

export const PlatesTargetContext = createContext<DataTarget | null>(null);

function usePlatesTarget(): DataTarget {
  const target = use(PlatesTargetContext);
  if (!target) throw new Error("The meals need App's PlatesTargetContext above them");
  return target;
}

export function usePlates() {
  return useDatabase(["plates", usePlatesTarget()]);
}

export function useMeals() {
  return useQuery(["plates", usePlatesTarget()], "meals");
}
