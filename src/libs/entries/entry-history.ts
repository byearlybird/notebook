import { changesNothing, joinChanges } from "./entry-changes";
import type { EntryChange, EntryFields } from "./entry-changes";
import type { EntryID } from "./entry-schema";

type Step = readonly EntryChange[];

export type EntryHistory = {
  /** Follows a write already under way. One that fails changed nothing, and isn't kept. */
  record: (write: Promise<Step>) => void;
  /** Each returns what it changed, which is nothing once there is no more to undo or redo. */
  undo: () => Promise<Step>;
  redo: () => Promise<Step>;
};

function renamed(step: Step, ids: ReadonlyMap<EntryID, EntryID>): Step {
  const fieldsOf = (fields: EntryFields | null) => {
    const parentId = fields?.parentId && ids.get(fields.parentId);
    return parentId ? { ...fields, parentId } : fields;
  };
  return step.map(({ id, before, after }) => ({
    id: ids.get(id) ?? id,
    before: fieldsOf(before),
    after: fieldsOf(after),
  }));
}

/** An empty row is deleted as it closes, which belongs with whatever emptied or added it. */
function isRowClosing(step: Step, last: Step | undefined): boolean {
  const [change] = step;
  return (
    step.length === 1 &&
    change?.after === null &&
    change.before?.text?.trim() === "" &&
    last?.some(({ id }) => id === change.id) === true
  );
}

export function createEntryHistory(
  apply: (changes: Step) => Promise<Step>,
  newId: () => EntryID,
): EntryHistory {
  let undoable: Step[] = [];
  let redoable: Step[] = [];
  // One at a time, in the order asked for: a step is known only once its write is in.
  let queue: Promise<unknown> = Promise.resolve();

  function push(step: Step): void {
    if (step.every(changesNothing)) return;
    redoable = [];
    const last = undoable.at(-1);
    if (!last || !isRowClosing(step, last)) {
      undoable.push(step);
      return;
    }
    undoable.pop();
    const joined = joinChanges([...last, ...step]);
    if (!joined.every(changesNothing)) undoable.push(joined);
  }

  async function reverse(step: Step): Promise<Step> {
    // A deleted entry's ID can't be used again, so one brought back gets another.
    const ids = new Map(
      step.filter(({ after }) => after === null).map(({ id }) => [id, newId()] as const),
    );
    undoable = undoable.map((other) => renamed(other, ids));
    redoable = redoable.map((other) => renamed(other, ids));
    return apply(
      renamed(step, ids).map(({ id, before, after }) => ({ id, before: after, after: before })),
    );
  }

  /** A step that another device's edits leave nothing of is passed over for the one before it. */
  async function step(take: () => Step | undefined, keep: (applied: Step) => void): Promise<Step> {
    for (let next = take(); next; next = take()) {
      const applied = await reverse(next);
      if (applied.every(changesNothing)) continue;
      keep(applied);
      return applied;
    }
    return [];
  }

  function enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = queue.then(run);
    queue = result.catch(() => {});
    return result;
  }

  return {
    record: (write) => {
      const settled = write.catch((): Step => []);
      void enqueue(async () => push(await settled));
    },
    undo: () =>
      enqueue(() =>
        step(
          () => undoable.pop(),
          (applied) => redoable.push(applied),
        ),
      ),
    redo: () =>
      enqueue(() =>
        step(
          () => redoable.pop(),
          (applied) => undoable.push(applied),
        ),
      ),
  };
}
