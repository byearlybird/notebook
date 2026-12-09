import { useStore } from "@nanostores/react";
import { addDays, startOfDay } from "@studio/utils";
import { atom } from "nanostores";
import { useEffect, useMemo } from "react";
import { notebookServer } from "../client";
import { useCalendarAccountActions, useNotebookQuery } from "../entries/use-notebook";
import { describeError, discoverCalendars, readCalendarObjects, sendThroughServer } from "./caldav";
import type { Discovery } from "./caldav";
import type { CalendarAccount, CalendarAccountID } from "./calendar-account";
import type { CalendarAccountActions } from "./calendar-account-actions";
import type { Calendar, CalendarOccurrence } from "./calendar-event";
import { expandOccurrences } from "./expand-occurrences";

type VisibleCalendars = {
  readonly calendars: readonly Calendar[];
  readonly occurrences: readonly CalendarOccurrence[];
};

/**
 * What the last read found: the shown calendars' occurrences, and why each
 * account that failed did. Held on the page and read again on each launch:
 * the account record is what syncs, not its events.
 */
type CalendarRead = {
  readonly occurrences: readonly CalendarOccurrence[];
  readonly errors: ReadonlyMap<CalendarAccountID, string>;
};

const $calendarRead = atom<CalendarRead>({ occurrences: [], errors: new Map() });

/** The calendars switched on and their occurrences, or null while no account is linked. */
export function useVisibleCalendars(): VisibleCalendars | null {
  const accounts = useNotebookQuery("calendarAccounts", []);
  const { occurrences } = useStore($calendarRead);
  // Kept the same between renders, so the day's events are only placed again when something changed
  return useMemo(() => {
    if (accounts === undefined || accounts.length === 0) return null;
    const calendars = accounts.flatMap((account) =>
      account.calendars.filter(({ shown }) => shown).map(({ url, title }) => ({ id: url, title })),
    );
    const shown = new Set(calendars.map(({ id }) => id));
    return {
      calendars,
      // A calendar switched off hides at once, before the read that leaves it out
      occurrences: occurrences.filter(({ calendarId }) => shown.has(calendarId)),
    };
  }, [accounts, occurrences]);
}

/** Why each account's last read failed, for Settings. */
export function useCalendarErrors(): ReadonlyMap<CalendarAccountID, string> {
  return useStore($calendarRead).errors;
}

/** How long a read stands before the next is due. Providers ask clients not to poll much faster. */
const READ_EVERY_MS = 5 * 60 * 1000;
/** Coming back to the app reads again unless the last read is this fresh. */
const FRESH_ON_RETURN_MS = 60 * 1000;

/**
 * Keeps the calendars current: read on opening, when an account or a switch
 * changes, every few minutes, and on coming back to the app. Mounted once,
 * in the root layout. There's no push: CalDAV has none a browser can hear.
 */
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
  /** What the read depends on, so a sync that changed nothing reads nothing again. */
  readonly key: string;
};

let lastRead: { key: string; atMs: number } | null = null;
let reading = false;
let queued: ReadRequest | null = null;

/**
 * Reads unless the last read was of the same accounts and switches within
 * `maxAgeMs`. One read at a time: a request while one runs is queued, the
 * newest replacing any before it, and only a read nothing is queued after
 * shows its result.
 */
function requestRead(
  accounts: readonly CalendarAccount[],
  actions: CalendarAccountActions,
  maxAgeMs: number,
): void {
  const key = readKey(accounts);
  if (lastRead?.key === key && Date.now() - lastRead.atMs < maxAgeMs) return;
  lastRead = { key, atMs: Date.now() };
  queued = { accounts, actions, key };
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

/** The span read, as epoch milliseconds: from three months back to a year ahead. Days outside show none. */
function readSpan(): { fromMs: number; toMs: number } {
  const today = startOfDay(new Date());
  return { fromMs: addDays(today, -92).getTime(), toMs: addDays(today, 366).getTime() };
}

/** Accounts whose calendars were found again since the page opened, so a new one appears. */
const rediscovered = new Set<CalendarAccountID>();

async function readAccounts({ accounts, actions }: ReadRequest): Promise<CalendarRead> {
  const { fromMs, toMs } = readSpan();
  const errors = new Map<CalendarAccountID, string>();
  // A calendar that couldn't be read keeps what the last read found, rather than emptying
  const unread = new Set<string>();
  const read = await Promise.all(
    accounts.map(async (account) => {
      const send = sendThroughServer(account, notebookServer);
      // Beside the stored list's reads, not before them: a list that changed is stored and read again
      const rediscovery = rediscovered.has(account.id)
        ? undefined
        : discoverCalendars(send, account.provider).then((discovery) => {
            if (!discovery.ok) {
              errors.set(account.id, describeError(discovery.error, account.provider));
              return;
            }
            rediscovered.add(account.id);
            if (!sameCalendars(account, discovery.value)) {
              void actions.updateAccountCalendars(account.id, discovery.value);
            }
          });
      const calendars = Promise.all(
        account.calendars
          .filter(({ shown }) => shown)
          .map(async ({ url }) => {
            const texts = await readCalendarObjects(send, url, fromMs, toMs);
            if (!texts.ok) {
              errors.set(account.id, describeError(texts.error, account.provider));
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
