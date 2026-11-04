import {
  ChevronDownIcon,
  CircleAlertIcon,
  CopyIcon,
  EllipsisIcon,
  RotateCwIcon,
  SparkleIcon,
  Trash2Icon,
} from "lucide-react";
import { save } from "@studio/app";
import { Button, Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger, Working } from "@studio/ui";
import { formatCalendarDate, localDayKey } from "@studio/utils";
import { useId } from "react";
import type { ReactNode } from "react";
import type { EntryDay } from "@studio/notebook-core/entries/entry-model";
import type { HabitLane } from "@studio/notebook-core/habits/habit-lanes";
import { useRecapActions } from "../entries/use-notebook";
import type { Recap } from "@studio/notebook-core/recaps/recap-schema";
import { formatWeek } from "./recap-week";
import { useRecapRequest } from "./recapping";

/**
 * The space between a week's Sunday and the Monday after it: a quiet button
 * that asks for the week's recap, and the recap once there is one. The week's
 * days are the ones on screen, so the outline sent is exactly what the reader
 * sees, unsaved rows included, with the week's habits.
 */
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
  const { deleteRecap, setCollapsed } = useRecapActions();
  const summaryId = useId();
  const week = formatWeek(weekStart, today);

  if (recapping?.kind === "working") {
    return (
      <SlotRule>
        <Working className="text-label font-medium">Recapping {week}…</Working>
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
    <article
      aria-label={`Weekly recap, ${week}`}
      className="rounded-content border border-border bg-surface px-5 py-4"
    >
      {/* The whole header folds the card: a bigger target than the caret alone. */}
      <h3>
        <button
          type="button"
          aria-expanded={!recap.collapsed}
          aria-controls={summaryId}
          className="group flex w-full items-center gap-1.5 rounded-detail text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          onClick={() => save(setCollapsed(recap.id, !recap.collapsed))}
        >
          <SparkleIcon
            aria-hidden="true"
            fill="currentColor"
            className="size-3.5 shrink-0 text-accent"
          />
          {/* Laid out as a day header is: the name, then its date, muted, on one baseline. */}
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
            <span className="text-subhead font-semibold">Weekly recap</span>
            <span className="text-caption font-medium text-text-muted">{week}</span>
          </span>
          <ChevronDownIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-text-muted transition-transform duration-150 group-hover:text-text group-aria-expanded:rotate-180 motion-reduce:transition-none"
          />
        </button>
      </h3>
      <div id={summaryId} hidden={recap.collapsed}>
        <p className="mt-2 whitespace-pre-line">{recap.summary}</p>
        <footer className="mt-3 flex items-center justify-between gap-3 text-micro text-text-muted">
          <span>
            Generated {formatCalendarDate(generatedAt, { now: today })},{" "}
            {generatedAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
          </span>
          <Menu>
            <MenuTrigger
              render={
                <Button
                  intent="ghost"
                  size="icon-sm"
                  aria-label={`Recap of ${week}`}
                  // Pulled into the padding so the footer stays one line of small text tall.
                  className="-my-2 -mr-2"
                />
              }
            >
              <EllipsisIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={request}>
                <RotateCwIcon />
                Regenerate
              </MenuItem>
              <MenuItem onClick={() => void copyRecap(week, recap.summary)}>
                <CopyIcon />
                Copy
              </MenuItem>
              <MenuSeparator />
              <MenuItem intent="danger" onClick={() => save(deleteRecap(weekKey))}>
                <Trash2Icon />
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

/** Why a recap request failed, beside the button to try again. */
export function RecapFailure({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-center gap-1.5 text-caption text-text-muted">
      <CircleAlertIcon aria-hidden="true" className="size-4 shrink-0 text-danger" />
      {message}
    </p>
  );
}

/** What sits on the slot's hairline, centred between the weeks. */
function SlotRule({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
      {children}
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </div>
  );
}

function copyRecap(week: string, summary: string): Promise<void> {
  return navigator.clipboard
    .writeText(`Weekly recap: ${week}\n\n${summary}`)
    .catch((error: unknown) => {
      console.error("Failed to copy recap", error);
    });
}
