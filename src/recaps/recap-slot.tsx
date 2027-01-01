import {
  CaretDownIcon,
  WarningCircleIcon,
  CopyIcon,
  DotsThreeIcon,
  ArrowClockwiseIcon,
  SparkleIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import {
  Button,
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
  Working,
} from "@byearlybird/ui";
import { useId } from "react";
import type { ReactNode } from "react";
import { save } from "../shared/save";
import { formatCalendarDate, formatTime, formatWeek, localDayKey } from "../utils/date";
import { copyText } from "../utils/copy-text";
import type { EntryDay } from "../libs/entries/entry-model";
import type { HabitLane } from "../libs/habits/habit-lanes";
import { useRecapActions } from "../use-notebook";
import type { Recap } from "../libs/recaps/recap-schema";
import { useRecapRequest } from "./recapping";

export function RecapSlot({
  weekStart,
  days,
  lanes,
  recap,
  today,
}: {
  weekStart: Date;
  days: EntryDay[];
  lanes: HabitLane[];
  recap: Recap | undefined;
  today: Date;
}) {
  const weekKey = localDayKey(weekStart);
  const { recapping, request } = useRecapRequest(weekStart, days, lanes);
  const { deleteRecap, setRecapCollapsed } = useRecapActions();
  const summaryId = useId();
  const week = formatWeek(weekStart, today);

  if (recapping?.kind === "working") {
    return (
      <SlotRule>
        <Working className="text-label">Recapping {week}…</Working>
      </SlotRule>
    );
  }

  const failure =
    recapping?.kind === "failed" ? <RecapFailure message={recapping.message} /> : null;
  const retry = (
    <Button intent="ghost" size="sm" onClick={request}>
      Try again
    </Button>
  );

  if (!recap) {
    if (failure) {
      return (
        <SlotRule>
          {failure}
          {retry}
        </SlotRule>
      );
    }
    return (
      <SlotRule>
        <Button intent="ghost" size="sm" onClick={request}>
          <SparkleIcon aria-hidden="true" />
          Recap {week}
        </Button>
      </SlotRule>
    );
  }

  const generatedAt = new Date(recap.generatedAt);
  return (
    // Cancels the page's side padding, so the band runs edge to edge with its text under the days'.
    <article
      aria-label={`Weekly recap, ${week}`}
      className="-mx-4 border-y border-border bg-surface-hover px-4 py-5 lg:-mx-6 lg:px-6 dark:bg-surface"
    >
      <h3>
        <button
          type="button"
          aria-expanded={!recap.collapsed}
          aria-controls={summaryId}
          className="group flex w-full items-center gap-1.5 rounded-detail text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          onClick={() => save(setRecapCollapsed(recap.id, !recap.collapsed))}
        >
          <SparkleIcon aria-hidden="true" weight="fill" className="size-3.5 shrink-0 text-accent" />
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
            <span className="text-subhead font-semibold">Weekly recap</span>
            <span className="text-caption font-medium text-text-muted">{week}</span>
          </span>
          <CaretDownIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-text-muted transition-transform duration-150 group-hover:text-text group-aria-expanded:rotate-180 motion-reduce:transition-none"
          />
        </button>
      </h3>
      <div id={summaryId} hidden={recap.collapsed}>
        <p className="mt-2 whitespace-pre-line pointer-fine:select-text">{recap.summary}</p>
        <footer className="mt-3 flex items-center justify-between gap-3 text-micro text-text-muted">
          <span>
            Generated {formatCalendarDate(generatedAt, { now: today })}, {formatTime(generatedAt)}
          </span>
          <Menu>
            <MenuTrigger
              render={
                <Button
                  intent="ghost"
                  size="icon-sm"
                  aria-label={`Recap of ${week}`}
                  className="-my-2 -mr-2"
                />
              }
            >
              <DotsThreeIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={request}>
                <ArrowClockwiseIcon />
                Regenerate
              </MenuItem>
              <MenuItem onClick={() => void copyRecap(week, recap.summary)}>
                <CopyIcon />
                Copy
              </MenuItem>
              <MenuSeparator />
              <MenuItem intent="danger" onClick={() => save(deleteRecap(weekKey))}>
                <TrashIcon />
                Delete
              </MenuItem>
            </MenuPopup>
          </Menu>
        </footer>
      </div>
      {failure ? (
        <div className="mt-3 flex items-center gap-2">
          {failure}
          {retry}
        </div>
      ) : null}
    </article>
  );
}

function RecapFailure({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-center gap-1.5 text-caption text-text-muted">
      <WarningCircleIcon aria-hidden="true" className="size-4 shrink-0 text-danger" />
      {message}
    </p>
  );
}

function SlotRule({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
      {children}
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </div>
  );
}

async function copyRecap(week: string, summary: string): Promise<void> {
  await copyText(`Weekly recap: ${week}\n\n${summary}`);
}
