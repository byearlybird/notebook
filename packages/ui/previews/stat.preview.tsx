import { Stat } from "@studio/ui";

export function Grid() {
  return (
    <div className="grid w-80 grid-cols-2 gap-3">
      <Stat label="Meals on target" value="64%" detail="▲ 8 pts vs previous 30 days" />
      <Stat label="Avg fullness" value="6.8" detail="87 meals" />
    </div>
  );
}
