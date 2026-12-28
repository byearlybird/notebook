import { Card } from "@byearlybird/ui";
import { useId } from "react";
import type { ReactNode } from "react";

export function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <Card render={<section aria-labelledby={headingId} />} className="items-start gap-3 p-4">
      <h2 id={headingId} className="text-subhead">
        {title}
      </h2>
      {children}
    </Card>
  );
}
