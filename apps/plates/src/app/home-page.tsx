import { GearIcon, PlusIcon } from "@phosphor-icons/react";
import { Page, PageCover } from "@studio/app";
import { Button, TabBar, TabBarItem, useIsDesktop } from "@byearlybird/ui";
import { cva } from "class-variance-authority";
import { useState } from "react";
import type { Meal } from "../meals/meal-schema";
import { MealSheet } from "../meals/meal-sheet";
import type { MealTarget } from "../meals/meal-sheet";
import { TimelineView } from "../meals/timeline-view";
import { useMealIcons } from "../meals/use-meal-icons";
import { SettingsSheet } from "../settings/settings-sheet";
import { useMeals } from "../plates";
import { RangeControl, TrendsView } from "../trends/trends-view";
import type { RangeDays } from "../trends/trends";
import { NavSidebar } from "./nav-sidebar";
import { VIEWS } from "./views";
import type { View } from "./views";

// Given to both the content and the title's row, so a control at the row's end
// lines up with the content's edge.
const pageContent = cva("mx-auto max-w-xl lg:mx-0", {
  variants: {
    view: {
      timeline: "lg:max-w-2xl",
      trends: "lg:max-w-5xl",
    },
  },
});

export function HomePage() {
  const read = useMeals();
  if (read.status === "error") throw read.error;
  const meals = read.data;
  useMealIcons(meals);
  const isDesktop = useIsDesktop();
  const [view, setView] = useState<View>("timeline");
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Here rather than in Trends, so the control can sit on the page's title row on desktop
  const [rangeDays, setRangeDays] = useState<RangeDays>(30);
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
  // On desktop the sidebar already shows the app's name.
  const title = view === "trends" ? "Trends" : isDesktop ? "Timeline" : "Plates";
  const contentWidth = pageContent({ view });
  const rangeControl = <RangeControl value={rangeDays} onValueChange={setRangeDays} />;

  return (
    <div className="flex h-full">
      {isDesktop && (
        <NavSidebar
          view={view}
          onViewChange={setView}
          onLog={() => openSheet({ kind: "new" })}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}
      <div className="min-w-0 flex-1">
        <Page
          className={contentWidth}
          cover={
            <PageCover
              title={title}
              className={contentWidth}
              titleAccessory={isDesktop && view === "trends" && rangeControl}
              actions={
                !isDesktop && (
                  <Button
                    intent="ghost"
                    size="icon"
                    aria-label="Settings"
                    aria-haspopup="dialog"
                    onClick={() => setSettingsOpen(true)}
                  >
                    <GearIcon />
                  </Button>
                )
              }
            />
          }
        >
          {view === "timeline" ? (
            <TimelineView
              meals={meals}
              onOpen={(meal: Meal) => openSheet({ kind: "edit", meal })}
            />
          ) : (
            <>
              {!isDesktop && rangeControl}
              <TrendsView meals={meals} rangeDays={rangeDays} />
            </>
          )}
        </Page>
      </div>
      {!isDesktop && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10 grid grid-cols-[auto_1fr_auto] gap-4 pr-[calc(var(--safe-right)+0.5rem)] pb-[calc(var(--safe-bottom)-0.75rem)] pl-[calc(var(--safe-left)+0.5rem)]">
          <div className="pointer-events-auto">
            <TabBar>
              {VIEWS.map(({ view: item, label, icon: Icon }) => (
                <TabBarItem
                  key={item}
                  render={<button type="button" />}
                  active={view === item}
                  onClick={() => setView(item)}
                >
                  <Icon />
                  {label}
                </TabBarItem>
              ))}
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
      )}
      <MealSheet
        session={sheet.session}
        openedAt={sheet.openedAt}
        open={sheet.open}
        target={sheet.target}
        meals={meals ?? []}
        onOpenChange={(open) => setSheet((current) => ({ ...current, open }))}
      />
      <SettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}
