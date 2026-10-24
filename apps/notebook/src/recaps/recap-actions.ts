import type { NotebookSpace } from "../db";
import { newRecapID } from "./recap-schema";
import type { RecapID } from "./recap-schema";
import { newestByWeek } from "./recap-week";

export type RecapActions = {
  /**
   * Writes the week's recap, replacing the one shown if there is one, so
   * recapping a week again keeps one recap rather than adding another. The
   * recap comes out unfolded, so a new summary is never hidden behind a fold.
   */
  saveRecap: (weekStart: string, summary: string, generatedAt: Date) => Promise<void>;
  /** Deletes every recap of the week, including any another device added before syncing. */
  deleteRecap: (weekStart: string) => Promise<void>;
  setCollapsed: (id: RecapID, collapsed: boolean) => Promise<void>;
};

export function createRecapActions(space: NotebookSpace): RecapActions {
  return {
    saveRecap: (weekStart, summary, generatedAt) =>
      space.transaction(async (tx) => {
        const { data } = await tx.query("recaps", { filter: (q) => q.eq("weekStart", weekStart) });
        const shown = newestByWeek(data).get(weekStart);
        const fields = { summary, generatedAt: generatedAt.toISOString(), collapsed: false };
        if (shown) {
          await tx.update("recaps", shown.id, fields);
          return;
        }
        await tx.insert("recaps", { id: newRecapID(), weekStart, ...fields });
      }),

    deleteRecap: (weekStart) =>
      space.transaction(async (tx) => {
        const { data } = await tx.query("recaps", { filter: (q) => q.eq("weekStart", weekStart) });
        for (const recap of data) await tx.delete("recaps", recap.id);
      }),

    setCollapsed: (id, collapsed) =>
      space.transaction(async (tx) => {
        // A recap deleted on another device has nothing left to fold.
        if (!(await tx.get("recaps", id))) return;
        await tx.update("recaps", id, { collapsed });
      }),
  };
}
