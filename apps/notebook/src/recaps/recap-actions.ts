import type { DayKey } from "@studio/utils";
import { insert, rows } from "../records";
import type { NotebookDb } from "../db";
import type { NotebookTx } from "../records";
import { newRecapID } from "./recap-schema";
import type { RecapID } from "./recap-schema";
import { newestByWeek } from "./recap-week";

export const recapMutators = {
  saveRecap: (tx: NotebookTx, weekStart: DayKey, summary: string, generatedAt: string) => {
    const recaps = rows(tx, "recaps", { where: { weekStart } });
    const shown = newestByWeek(recaps).get(weekStart);
    const fields = { summary, generatedAt, collapsed: false };
    if (shown) {
      tx.update("recaps", shown.id, fields);
      return;
    }
    insert(tx, "recaps", { id: newRecapID(), weekStart, ...fields });
  },

  deleteRecap: (tx: NotebookTx, weekStart: DayKey) => {
    for (const recap of rows(tx, "recaps", { where: { weekStart } })) {
      tx.delete("recaps", recap.id);
    }
  },

  setRecapCollapsed: (tx: NotebookTx, id: RecapID, collapsed: boolean) => {
    if (tx.get("recaps", id)) tx.update("recaps", id, { collapsed });
  },
};

export type RecapActions = Pick<NotebookDb["mutate"], keyof typeof recapMutators>;
