import { Switch } from "@studio/ui";

export function States() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <label className="flex items-center gap-2">
        <Switch />
        Off
      </label>
      <label className="flex items-center gap-2">
        <Switch defaultChecked />
        On
      </label>
      <label className="flex items-center gap-2 text-text-disabled">
        <Switch disabled />
        Disabled
      </label>
    </div>
  );
}
