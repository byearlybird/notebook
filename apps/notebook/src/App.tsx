import { DailyNotesView } from "./daily-notes-view.tsx";
import { UpdatePrompt } from "./update-prompt.tsx";

export function App() {
  return (
    <div className="flex h-full overflow-hidden">
      <DailyNotesView />
      <UpdatePrompt />
    </div>
  );
}
