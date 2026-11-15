import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@studio/ui";

export function Default() {
  return (
    <Collapsible defaultOpen className="w-60">
      <h2 className="pb-1">
        <CollapsibleTrigger>Pinned</CollapsibleTrigger>
      </h2>
      <CollapsiblePanel>
        <ul className="flex flex-col gap-2 py-1 text-body">
          <li>Call the plumber</li>
          <li>Renew passport</li>
          <li>Book the dentist</li>
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  );
}
