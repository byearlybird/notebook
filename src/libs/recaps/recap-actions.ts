import type { Tx } from "@byearlybird/starling-db";
import type { DayKey } from "../../utils/date";
import { recordsIn } from "../collections";
import type { Actions } from "../actions";
import type { RecapCollections } from "./recap-schema";
import { newestByWeek } from "./recap-week";

type RecapTx = Tx<RecapCollections>;

const { insert, rows } = recordsIn<RecapCollections>();

export const recapMutators = {
  saveRecap: (tx: RecapTx, weekStart: DayKey, summary: string, generatedAt: string) => {
    const recaps = rows(tx, "recaps", { where: { weekStart } });
    const shown = newestByWeek(recaps).get(weekStart);
    const fields = { summary, generatedAt, collapsed: false };
    if (shown) {
      tx.update("recaps", shown.id, fields);
      return;
    }
    insert(tx, "recaps", { id: crypto.randomUUID(), weekStart, ...fields });
  },

  deleteRecap: (tx: RecapTx, weekStart: DayKey) => {
    for (const recap of rows(tx, "recaps", { where: { weekStart } })) {
      tx.delete("recaps", recap.id);
    }
  },

  setRecapCollapsed: (tx: RecapTx, id: string, collapsed: boolean) => {
    if (tx.get("recaps", id)) tx.update("recaps", id, { collapsed });
  },
};

export type RecapActions = Actions<typeof recapMutators>;
