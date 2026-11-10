import { collection, openClient, sqliteStorage } from "@byearlybird/starling-client";
import type { Client, ReadTransaction, Space } from "@byearlybird/starling-client";
import { useClient } from "@byearlybird/starling-react";
import type { AppIdentity } from "@studio/app";
import { mealSchema } from "./meals/meal-schema";

const collections = {
  meals: collection({ schema: mealSchema, key: "id" }),
};

type PlatesSpace = Space<typeof collections>;
type PlatesClient = Client<typeof collections>;
type ReadTx = ReadTransaction<typeof collections>;

const PLATES_APP: AppIdentity = { name: "Plates", data: "meals" };

/** Opens the data on this device; it syncs once the user signs in and unlocks it in Settings. */
function openPlates(): Promise<PlatesClient> {
  return openClient({
    name: "plates",
    collections,
    storage: sqliteStorage({ name: "plates-records" }),
  });
}

/** The data opened in main.tsx */
function usePlatesSpace(): PlatesSpace {
  return useClient<PlatesClient>().space;
}

export { openPlates, PLATES_APP, usePlatesSpace };
export type { PlatesClient, PlatesSpace, ReadTx };
