import { useId } from "react";
import { usePinnedEntries } from "../entries/use-pinned-entries";
import { PinnedLinks } from "../home/pinned-links";
import { openHomeAt } from "./router";

/** The nav sidebar's pinned entries, under their heading; nothing while none are pinned. */
export function NavPinned() {
  const headingId = useId();
  const pinned = usePinnedEntries();
  if (!pinned || pinned.length === 0) return null;

  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="px-3 pb-1 text-caption font-bold text-text-muted">
        Pinned
      </h2>
      <PinnedLinks entries={pinned} onOpen={(entry) => openHomeAt(entry.date)} />
    </section>
  );
}
