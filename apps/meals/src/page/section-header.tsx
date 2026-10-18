/** A recipe section's heading, with a count beside it and a rule to the edge, as Notebook heads its days. */
export function SectionHeader({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <h2 className="font-display text-subhead">{title}</h2>
      <p className="text-caption font-medium text-text-muted tabular-nums">{detail}</p>
      <span className="h-px flex-1 self-center bg-border" aria-hidden="true" />
    </div>
  );
}
