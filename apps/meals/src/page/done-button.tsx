import { Button } from "@studio/ui";

/** Closes a screen that is a flow of its own, such as editing or cooking. */
export function DoneButton({ onClick }: { onClick: () => void }) {
  return (
    <Button intent="secondary" size="sm" onClick={onClick}>
      Done
    </Button>
  );
}
