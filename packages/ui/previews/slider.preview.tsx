import { Slider } from "@studio/ui";
import { useState } from "react";

export function WithTarget() {
  const [value, setValue] = useState(6);
  return (
    <div className="w-80">
      <Slider
        aria-label="Fullness"
        min={1}
        max={10}
        target={[6, 7]}
        value={value}
        onValueChange={setValue}
      />
    </div>
  );
}

export function Short() {
  return (
    <div className="w-80">
      <Slider aria-label="Rating" min={1} max={5} defaultValue={3} />
    </div>
  );
}
