import { Checkbox } from "@studio/ui";

export function States() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <label className="flex items-center gap-2">
        <Checkbox />
        Unchecked
      </label>
      <label className="flex items-center gap-2">
        <Checkbox defaultChecked />
        Checked
      </label>
      <label className="flex items-center gap-2">
        <Checkbox indeterminate />
        Indeterminate
      </label>
      <label className="flex items-center gap-2 text-text-disabled">
        <Checkbox disabled />
        Disabled
      </label>
    </div>
  );
}
