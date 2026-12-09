import { TextButton } from "@studio/ui";

export function Tones() {
  return (
    <div className="flex flex-col items-start gap-3">
      <TextButton>How to make one</TextButton>
      <TextButton tone="muted" className="text-label">
        Use now
      </TextButton>
    </div>
  );
}

export function InText() {
  return (
    <p className="max-w-64 text-caption text-text-muted">
      Not your iCloud password: one made for Notebook alone, which you can revoke.{" "}
      <TextButton>How to make one</TextButton>
    </p>
  );
}
