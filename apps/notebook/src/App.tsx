import { WelcomeDialog } from "./account/account-panel.tsx";
import { DailyNotesView } from "./daily-notes-view.tsx";
import { UpdatePrompt } from "./update-prompt.tsx";

export function App() {
  return (
    <div className="flex h-full flex-col overflow-hidden lg:flex-row">
      <DailyNotesView />
      <WelcomeDialog />
      <UpdatePrompt />
    </div>
  );
}
