import { ChartLineIcon, ListBulletsIcon, PlusIcon } from "@phosphor-icons/react";
import { Page, PageCover, useLiveQuery } from "@studio/app";
import { Button, TabBar, TabBarItem } from "@studio/ui";
import { useState } from "react";
import { usePlatesSpace } from "../db";
import { readMeals } from "../meals/meal-queries";
import type { Meal } from "../meals/meal-schema";
import { MealSheet } from "../meals/meal-sheet";
import type { MealTarget } from "../meals/meal-sheet";
import { TimelineView } from "../meals/timeline-view";
import { useMealIcons } from "../meals/use-meal-icons";
import { SettingsButton } from "../settings/settings-button";
import { TrendsView } from "../trends/trends-view";

type View = "timeline" | "trends";

/**
 * The whole app on one screen: the timeline or the trends, switched by the
 * tab bar, and the + button beside it that logs a meal from either. Both views read the
 * same meals, so switching never waits on a read.
 */
export function HomePage() {
  const meals = useLiveQuery(usePlatesSpace(), readMeals, []);
  useMealIcons(meals);
  const [view, setView] = useState<View>("timeline");
  // The target outlives `open`, so the sheet keeps its content while it slides away.
  // `session` counts openings, so each one starts a fresh form, and `openedAt` is
  // when, taken here because rendering the sheet must not read the clock.
  const [sheet, setSheet] = useState<{
    open: boolean;
    target: MealTarget;
    session: number;
    openedAt: Date;
  }>(() => ({ open: false, target: { kind: "new" }, session: 0, openedAt: new Date() }));
  const openSheet = (target: MealTarget) => {
    const openedAt = new Date();
    setSheet((current) => ({ open: true, target, session: current.session + 1, openedAt }));
  };

  return (
    <Page
      className="mx-auto max-w-xl"
      cover={
        <PageCover title={view === "trends" ? "Trends" : "Plates"} actions={<SettingsButton />} />
      }
    >
      {view === "timeline" ? (
        <TimelineView meals={meals} onOpen={(meal: Meal) => openSheet({ kind: "edit", meal })} />
      ) : (
        <TrendsView meals={meals} />
      )}
      {/* The tabs at the left and the + at the right, on one line over the page */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10 grid grid-cols-[auto_1fr_auto] gap-4 pr-[calc(var(--safe-right)+0.5rem)] pb-[calc(var(--safe-bottom)-0.75rem)] pl-[calc(var(--safe-left)+0.5rem)]">
        {/* The wrapper shrinks to the tabs, so the bar is only as wide as they need */}
        <div className="pointer-events-auto">
          <TabBar>
            <TabBarItem
              render={<button type="button" />}
              active={view === "timeline"}
              onClick={() => setView("timeline")}
            >
              <ListBulletsIcon />
              Timeline
            </TabBarItem>
            <TabBarItem
              render={<button type="button" />}
              active={view === "trends"}
              onClick={() => setView("trends")}
            >
              <ChartLineIcon />
              Trends
            </TabBarItem>
          </TabBar>
        </div>
        <Button
          size="fab"
          aria-label="Log a meal or snack"
          className="pointer-events-auto col-start-3"
          onClick={() => openSheet({ kind: "new" })}
        >
          <PlusIcon weight="bold" />
        </Button>
      </div>
      <MealSheet
        session={sheet.session}
        openedAt={sheet.openedAt}
        open={sheet.open}
        target={sheet.target}
        meals={meals ?? []}
        onOpenChange={(open) => setSheet((current) => ({ ...current, open }))}
      />
    </Page>
  );
}
