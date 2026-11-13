import { useAtom } from "@studio/app";
import { Sheet } from "@studio/ui";
import { SettingsSections } from "./settings-sections";
import { $settingsOpen } from "./settings-state";

/** Settings on a wide screen: a wide drawer over the tab, opened from the nav sidebar. */
export function SettingsSheet() {
  const open = useAtom($settingsOpen);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => $settingsOpen.set(next)}
      title="Settings"
      size="large"
    >
      <div className="flex flex-col gap-8">
        <SettingsSections />
      </div>
    </Sheet>
  );
}
