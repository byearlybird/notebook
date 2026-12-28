import { createPage } from "@byearlybird/router/react";
import { HabitsView } from "../habits/habits-view";
import { DailyNotesView } from "../home/daily-notes-view";
import { TasksView } from "../tasks/tasks-view";
import { DayKeySchema, localDayFromKey } from "../utils/date";

export const homePage = createPage({ component: () => <DailyNotesView /> });

export const dayPage = createPage({
  params: ["dayKey"],
  component: ({ params }) => {
    const day = DayKeySchema.safeParse(params.dayKey);
    // Keyed because Back can go from one day to another, and Home reads its first date only once
    return (
      <DailyNotesView
        key={params.dayKey}
        initialDate={day.success ? localDayFromKey(day.data) : undefined}
      />
    );
  },
});

export const tasksPage = createPage({ component: TasksView });

export const habitsPage = createPage({ component: HabitsView });
