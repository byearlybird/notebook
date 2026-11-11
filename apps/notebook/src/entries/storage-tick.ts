let ticks = 0;

/**
 * A number later than every one given before. Storage runs reads and writes
 * one at a time, so a read that takes its tick after a write took its own
 * shows that write. An editor uses this to tell stored rows that show its last
 * save from ones read before it, which would undo what was typed.
 */
export function nextStorageTick(): number {
  ticks += 1;
  return ticks;
}
