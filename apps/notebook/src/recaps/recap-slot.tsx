import {
  ArrowClockwiseIcon,
  CaretDownIcon,
  CopyIcon,
  DotsThreeIcon,
  SparkleIcon,
  TrashIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { Button, Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger, Working } from "@studio/ui";
import { formatCalendarDate, localDayKey } from "@studio/utils";
import { useId } from "react";
import type { ReactNode } from "react";
import type { EntryDay } from "../entries/entry-model";
import { useRecapActions } from "../entries/use-notebook";
import type { Recap } from "./recap-schema";
import { formatWeek, weekOutline } from "./recap-week";
import { recapWeek, useRecapping } from "./recapping";

/**
 * The space between a week's Sunday and the Monday after it: a quiet button
 * that asks for the week's recap, and the recap once there is one. The week's
 * days are the ones on screen, so the outline sent is exactly what the reader
 * sees, unsaved rows included.
 */
export function RecapSlot({
  weekStart,
  days,
  recap,
  today,
}: {
  weekStart: Date;
  days: EntryDay[];
  recap: Recap | undefined;
  today: Date;
}) {
  const weekKey = localDayKey(weekStart);
  const recapping = useRecapping(weekKey);
  const { saveRecap, deleteRecap, setCollapsed } = useRecapActions();
  const summaryId = useId();
  const week = formatWeek(weekStart, today);
  const request = () => void recapWeek(weekKey, weekOutline(days), saveRecap);

  if (recapping?.kind === "working") {
    return (
      <SlotRule>
        <Working className="text-label font-medium">Recapping {week}…</Working>
      </SlotRule>
    );
  }

  const failure =
    recapping?.kind === "failed" ? (
      <p role="alert" className="flex items-center gap-1.5 text-caption text-text-muted">
        <WarningCircleIcon aria-hidden="true" className="size-4 shrink-0 text-danger" />
        {recapping.message}
      </p>
    ) : null;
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
          className="group flex w-full items-center gap-1.5 rounded-content text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          onClick={() => {
            setCollapsed(recap.id, !recap.collapsed).catch((error: unknown) => {
              console.error("Failed to fold recap", error);
            });
          }}
        >
          <SparkleIcon aria-hidden="true" weight="fill" className="size-3.5 shrink-0 text-accent" />
          {/* Laid out as a day header is: the name, then its date, muted, on one baseline. */}
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
            <span className="font-display text-subhead font-semibold">Weekly recap</span>
            <span className="text-caption font-medium text-text-muted">{week}</span>
          </span>
          <CaretDownIcon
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
              <DotsThreeIcon weight="bold" />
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
              <MenuItem
                intent="danger"
                onClick={() => {
                  deleteRecap(weekKey).catch((error: unknown) => {
                    console.error("Failed to delete recap", error);
                  });
                }}
              >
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
