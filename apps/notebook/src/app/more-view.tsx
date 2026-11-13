import { SettingsSections } from "../settings/settings-sections";
import { TabPage } from "./tab-page";

/** The phone's More tab, which holds Settings; the tab's name leaves room for what joins it. */
export function MoreView() {
  return (
    <TabPage title="Settings" className="max-w-xl gap-8">
      <SettingsSections />
    </TabPage>
  );
}
