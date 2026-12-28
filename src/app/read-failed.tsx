import { Button } from "@byearlybird/ui";

export function ReadFailed() {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 p-6 text-sm">
      <p>Couldn't read your notebook.</p>
      <p className="text-text-muted">This browser may be blocking storage for this site.</p>
      <Button size="sm" intent="secondary" onClick={() => window.location.reload()}>
        Try again
      </Button>
    </div>
  );
}
