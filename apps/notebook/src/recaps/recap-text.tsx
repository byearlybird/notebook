import { SparkleIcon } from "@phosphor-icons/react";

export function RecapMark() {
  return <SparkleIcon aria-hidden="true" weight="fill" className="size-3.5 shrink-0 text-accent" />;
}

export function RecapSummary({ summary }: { summary: string }) {
  return <p className="mt-2 whitespace-pre-line pointer-fine:select-text">{summary}</p>;
}
