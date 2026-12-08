import type { DayKey } from "@studio/utils";
import { insert, rows } from "../records";
import type { NotebookDb } from "../db";
import type { NotebookTx } from "../records";
import { newRecapID } from "./recap-schema";
import type { RecapID } from "./recap-schema";
import { newestByWeek } from "./recap-week";

export const recapMutators = {
  /**
   * Writes the week's recap, replacing the one shown if there is one, so
   * recapping a week again keeps one recap rather than adding another. The
   * recap comes out unfolded, so a new summary is never hidden behind a fold.
   * `generatedAt` is an ISO timestamp.
   */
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

  /** Deletes every recap of the week, including any another device added before syncing. */
  deleteRecap: (tx: NotebookTx, weekStart: DayKey) => {
    for (const recap of rows(tx, "recaps", { where: { weekStart } })) {
      tx.delete("recaps", recap.id);
    }
  },

  setRecapCollapsed: (tx: NotebookTx, id: RecapID, collapsed: boolean) => {
    // A recap deleted on another device has nothing left to fold.
    if (tx.get("recaps", id)) tx.update("recaps", id, { collapsed });
  },
};

export type RecapActions = Pick<NotebookDb["mutate"], keyof typeof recapMutators>;
