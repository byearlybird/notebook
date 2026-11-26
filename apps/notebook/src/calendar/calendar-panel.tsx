import { Button, Switch } from "@studio/ui";
import { absurd } from "@studio/utils";
import { useState } from "react";
import type { DeviceCalendar } from "./calendar-native";
import {
  connectCalendars,
  setCalendarShown,
  useCalendarState,
  useHiddenCalendarIds,
} from "./calendar-store";

/**
 * Settings' calendars: asking to read the device's calendars, then a switch
 * for each, grouped by account. Calendars are added in the device's own
 * settings or Calendar app, not here.
 */
export function CalendarPanel() {
  const state = useCalendarState();
  switch (state.kind) {
    case "unavailable":
    case "loading":
      return null;
    case "failed":
      return <p className="text-caption text-danger">{state.error}</p>;
    case "no-access":
      return <NoAccess access={state.access} />;
    case "ready":
      return <CalendarList calendars={state.calendars} />;
    default:
      return absurd(state);
  }
}

function NoAccess({ access }: { access: "denied" | "not-determined" | "restricted" }) {
  switch (access) {
    case "not-determined":
      return <ConnectCalendars />;
    case "denied":
      return (
        <p className="text-label text-text-muted">
          Notebook can't read your calendars. To show their events beside your days, allow it under
          Privacy & Security, then Calendars, in your device's settings.
        </p>
      );
    case "restricted":
      return (
        <p className="text-label text-text-muted">
          Calendar access is restricted on this device, such as by Screen Time.
        </p>
      );
    default:
      return absurd(access);
  }
}

function ConnectCalendars() {
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-label text-text-muted">
        Show the events from your calendars, such as iCloud, Google or Outlook, beside your days.
        They're read on this device and never synced.
      </p>
      <Button
        intent="secondary"
        size="sm"
        disabled={asking}
        onClick={() => {
          setAsking(true);
          void connectCalendars().finally(() => setAsking(false));
        }}
      >
        Show calendars
      </Button>
    </div>
  );
}

function CalendarList({ calendars }: { calendars: readonly DeviceCalendar[] }) {
  const hidden = useHiddenCalendarIds();
  if (calendars.length === 0) {
    return (
      <p className="text-label text-text-muted">
        There are no calendars on this device. Add an account in your device's settings, or a
        calendar in the Calendar app.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {groupBySource(calendars).map(([source, inSource]) => (
        <section key={source} className="flex flex-col gap-2">
          {source !== "" && <h3 className="text-caption text-text-muted">{source}</h3>}
          <ul className="flex flex-col gap-2">
            {inSource.map((calendar) => (
              <li key={calendar.id}>
                <label className="flex items-center justify-between gap-3 text-label">
                  <span className="min-w-0 truncate">{calendar.title}</span>
                  <Switch
                    checked={!hidden.has(calendar.id)}
                    onCheckedChange={(shown) => setCalendarShown(calendar.id, shown)}
                  />
                </label>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="text-caption text-text-muted">
        Switches apply to this device only. To add a calendar from a link, subscribe to it in the
        Calendar app.
      </p>
    </div>
  );
}

/** Calendars by account, accounts and calendars in alphabetical order. */
function groupBySource(
  calendars: readonly DeviceCalendar[],
): [source: string, calendars: DeviceCalendar[]][] {
  const bySource = new Map<string, DeviceCalendar[]>();
  for (const calendar of calendars) {
    const inSource = bySource.get(calendar.source) ?? [];
    inSource.push(calendar);
    bySource.set(calendar.source, inSource);
  }
  return [...bySource]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([source, inSource]) => [
      source,
      inSource.toSorted((a, b) => a.title.localeCompare(b.title)),
    ]);
}
