import { CaretDownIcon, ClockIcon } from "@phosphor-icons/react";
import { Message, TextButton } from "@byearlybird/ui";
import { formatCalendarDate, formatRelativeDay, localDayKey } from "@studio/utils";
import { cx } from "class-variance-authority";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function formatDay(day: Date, now: Date) {
  return formatRelativeDay(day, now) ?? formatCalendarDate(day, { weekday: true, now });
}

function toInputValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${localDayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * iOS ignores the input's `max` (https://bugs.webkit.org/show_bug.cgi?id=223128), so a time still
 * to come is flagged here, and the sheet's Save refuses it.
 */
export function EatenAtPicker({
  value,
  onChange,
  now,
  changed,
  onReset,
}: {
  value: Date | undefined;
  onChange: (value: Date) => void;
  now: Date;
  changed: boolean;
  onReset?: () => void;
}) {
  const at = value ?? now;

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <span
          className={cx(
            "relative -me-1.5 flex items-center gap-1 rounded-detail px-1.5 text-label transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-focus-ring hover:bg-surface-hover motion-reduce:transition-none",
            changed ? "text-accent" : "text-text-muted",
          )}
        >
          <ClockIcon aria-hidden="true" className="size-3.5 shrink-0" />
          {formatDay(at, now)}, {value ? timeFormat.format(value) : "now"}
          <CaretDownIcon aria-hidden="true" className="size-2.5 shrink-0 opacity-70" />
          <input
            type="datetime-local"
            aria-label="When eaten"
            value={toInputValue(at)}
            max={toInputValue(now)}
            // Clearing it (iOS's Reset) leaves the time as it was
            onChange={(event) => event.target.value && onChange(new Date(event.target.value))}
            className="absolute inset-0 size-full cursor-pointer appearance-none text-body opacity-0"
          />
        </span>
        {onReset && value && (
          <TextButton tone="muted" className="px-1 text-label" onClick={onReset}>
            Use now
          </TextButton>
        )}
      </div>
      {value && value > now && <Message tone="danger">That time hasn't happened yet.</Message>}
    </div>
  );
}
