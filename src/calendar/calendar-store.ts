import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import { useEffect, useMemo } from "react";
import { addDays, startOfDay } from "../utils/date";
import { notebookServer } from "../client";
import { useCalendarAccountActions, useNotebookQuery } from "../use-notebook";
import {
  logAndDescribeError,
  discoverCalendars,
  readCalendarObjects,
  sendThroughServer,
} from "../libs/calendar/caldav";
import type { Discovery } from "../libs/calendar/caldav";
import type { CalendarAccount, CalendarAccountID } from "../libs/calendar/calendar-account";
import type { CalendarAccountActions } from "../libs/calendar/calendar-account-actions";
import type { Calendar, CalendarOccurrence } from "../libs/calendar/calendar-event";
import { expandOccurrences } from "../libs/calendar/expand-occurrences";

type VisibleCalendars = {
  readonly calendars: readonly Calendar[];
  readonly occurrences: readonly CalendarOccurrence[];
};

type CalendarRead = {
  readonly occurrences: readonly CalendarOccurrence[];
  readonly errors: ReadonlyMap<CalendarAccountID, string>;
};

const $calendarRead = atom<CalendarRead>({ occurrences: [], errors: new Map() });

export function useVisibleCalendars(): VisibleCalendars | null {
  const accounts = useNotebookQuery("calendarAccounts", []);
  const { occurrences } = useStore($calendarRead);
  return useMemo(() => {
    if (accounts === undefined || accounts.length === 0) return null;
    const calendars = accounts.flatMap((account) =>
      account.calendars.filter(({ shown }) => shown).map(({ url, title }) => ({ id: url, title })),
    );
    const shown = new Set(calendars.map(({ id }) => id));
    return {
      calendars,
      occurrences: occurrences.filter(({ calendarId }) => shown.has(calendarId)),
    };
  }, [accounts, occurrences]);
}

export function useCalendarErrors(): ReadonlyMap<CalendarAccountID, string> {
  return useStore($calendarRead).errors;
}

/** Providers ask clients not to poll much faster. */
const READ_EVERY_MS = 5 * 60 * 1000;
const FRESH_ON_RETURN_MS = 60 * 1000;

/** Polls, since CalDAV has no push a browser can hear. Mount it once. */
export function useCalendarSync(): void {
  const accounts = useNotebookQuery("calendarAccounts", []);
  const actions = useCalendarAccountActions();
  useEffect(() => {
    if (accounts === undefined) return;
    requestRead(accounts, actions, READ_EVERY_MS);
    const readIfVisible = (maxAgeMs: number) => {
      if (document.visibilityState === "visible") requestRead(accounts, actions, maxAgeMs);
    };
    // A desktop window coming back to the front may never have been hidden, so focus counts too
    const onReturn = () => readIfVisible(FRESH_ON_RETURN_MS);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    // Checked each minute, since the query hands over a new list after every sync, which
    // starts this effect, and its timer, over.
    const interval = window.setInterval(() => readIfVisible(READ_EVERY_MS), 60 * 1000);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.clearInterval(interval);
    };
  }, [accounts, actions]);
}

type ReadRequest = {
  readonly accounts: readonly CalendarAccount[];
  readonly actions: CalendarAccountActions;
};

let lastRead: { key: string; atMs: number } | null = null;
let reading = false;
let queued: ReadRequest | null = null;

function requestRead(
  accounts: readonly CalendarAccount[],
  actions: CalendarAccountActions,
  maxAgeMs: number,
): void {
  const key = readKey(accounts);
  if (lastRead?.key === key && Date.now() - lastRead.atMs < maxAgeMs) return;
  lastRead = { key, atMs: Date.now() };
  queued = { accounts, actions };
  if (reading) return;
  reading = true;
  void (async () => {
    try {
      while (queued !== null) {
        const next = queued;
        queued = null;
        const read = await readAccounts(next);
        if (queued === null) $calendarRead.set(read);
      }
    } finally {
      reading = false;
    }
  })();
}

function readKey(accounts: readonly CalendarAccount[]): string {
  return JSON.stringify(
    accounts.map(({ id, provider, username, appPassword, addresses, calendars }) => [
      id,
      provider,
      username,
      appPassword,
      addresses,
      calendars.filter(({ shown }) => shown).map(({ url }) => url),
    ]),
  );
}

function readSpan(): { fromMs: number; toMs: number } {
  const today = startOfDay(new Date());
  return { fromMs: addDays(today, -92).getTime(), toMs: addDays(today, 366).getTime() };
}

const rediscovered = new Set<CalendarAccountID>();

async function readAccounts({ accounts, actions }: ReadRequest): Promise<CalendarRead> {
  const { fromMs, toMs } = readSpan();
  const errors = new Map<CalendarAccountID, string>();
  const unread = new Set<string>();
  const read = await Promise.all(
    accounts.map(async (account) => {
      const send = sendThroughServer(account, notebookServer);
      // Beside the stored list's reads, not before them: a list that changed is stored and read again
      const rediscovery = rediscovered.has(account.id)
        ? undefined
        : discoverCalendars(send, account.provider).then((discovery) => {
            if (!discovery.ok) {
              errors.set(account.id, logAndDescribeError(discovery.error, account.provider));
              return;
            }
            rediscovered.add(account.id);
            if (!sameCalendars(account, discovery.value)) {
              actions
                .updateAccountCalendars(account.id, discovery.value)
                .catch((error: unknown) => {
                  console.error("Couldn't store an account's calendars", error);
                  // So that the next read looks for them again.
                  rediscovered.delete(account.id);
                });
            }
          });
      const calendars = Promise.all(
        account.calendars
          .filter(({ shown }) => shown)
          .map(async ({ url }) => {
            const texts = await readCalendarObjects(send, url, fromMs, toMs);
            if (!texts.ok) {
              errors.set(account.id, logAndDescribeError(texts.error, account.provider));
              unread.add(url);
            }
            return {
              calendarId: url,
              addresses: account.addresses,
              texts: texts.ok ? texts.value : [],
            };
          }),
      );
      await rediscovery;
      return calendars;
    }),
  );
  const kept = $calendarRead.get().occurrences.filter(({ calendarId }) => unread.has(calendarId));
  const expanded = await expandOccurrences({ calendars: read.flat(), fromMs, toMs });
  if (!expanded.ok) {
    for (const { id } of accounts) errors.set(id, expanded.error);
    return { occurrences: $calendarRead.get().occurrences, errors };
  }
  return { occurrences: [...expanded.value, ...kept], errors };
}

function sameCalendars(account: CalendarAccount, { calendars, addresses }: Discovery): boolean {
  const listed = (list: readonly { url: string; title: string }[]) =>
    JSON.stringify(list.map(({ url, title }) => [url, title]));
  return (
    listed(account.calendars) === listed(calendars) &&
    JSON.stringify(account.addresses) === JSON.stringify(addresses)
  );
}
