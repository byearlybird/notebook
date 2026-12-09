import { Message } from "@studio/ui";

export function Tones() {
  return (
    <div className="flex flex-col gap-2">
      <Message tone="muted">Added 12 entries.</Message>
      <Message tone="danger">Couldn't read backup.json.</Message>
    </div>
  );
}
