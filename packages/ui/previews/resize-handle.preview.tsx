import { ResizeHandle } from "@studio/ui";
import { useState } from "react";

export function Default() {
  const [widthPx, setWidthPx] = useState(240);

  return (
    <div
      style={{ width: widthPx }}
      className="relative h-60 rounded-content border border-border bg-surface p-4 text-body"
    >
      {widthPx}px
      <ResizeHandle
        label="Resize panel"
        widthPx={widthPx}
        minWidthPx={200}
        maxWidthPx={400}
        defaultWidthPx={240}
        onWidthChange={setWidthPx}
      />
    </div>
  );
}
