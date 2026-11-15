import { useStore } from "@nanostores/react";
import { useLiveQuery } from "@studio/app";
import { fetch as shellFetch } from "@tauri-apps/plugin-http";
import { compareCalendars } from "./calendar-schema";
import type { Calendar, CalendarID } from "./calendar-schema";
import { Err } from "@studio/utils";
import { atom } from "nanostores";
import type { Result } from "@studio/utils";
import { useEffect, useMemo } from "react";
import { useNotebookSpace } from "../entries/use-notebook";
import type { Occurrence } from "./calendar-day";
import type { ReadReply, ReadRequest } from "./calendar-worker";
import { readCapped } from "./read-capped";

const REFRESH_AFTER_MS = 15 * 60 * 1000;
/**
 * A host that never answers, such as behind a captive portal, would keep its
 * calendar loading until the app restarts.
 */
const REQUEST_TIMEOUT_MS = 30 * 1000;
/** Far more than a busy calendar's feed, which is a few megabytes at most. */
const MAX_FEED_BYTES = 10 * 1024 * 1024;
/** A feed not read by then is taken for one that never will be. */
const READ_TIMEOUT_MS = 30 * 1000;
/** How often to check whether REFRESH_AFTER_MS has passed. A 15-minute timer would miss by the length of a fetch and wait 15 more. */
const CHECK_EVERY_MS = 60 * 1000;

/**
 * What this device has read of one calendar's feed. Feeds aren't stored:
 * each device fetches them while open. After a failed refresh a loaded feed
 * stays loaded, so going offline doesn't empty it.
 */
export type CalendarFeed =
  | { readonly kind: "loading" }
  | {
      readonly kind: "loaded";
      readonly occurrences: readonly Occurrence[];
      readonly checkedAtMs: number;
    }
  | { readonly kind: "failed"; readonly error: string; readonly checkedAtMs: number };

/** Feeds by calendar, one for each of the account's calendars once useCalendarRefresh has seen it. */
const $feeds = atom<ReadonlyMap<CalendarID, CalendarFeed>>(new Map());

const LOADING: CalendarFeed = { kind: "loading" };

/** A calendar beside what this device has read of its feed. */
export type CalendarWithFeed = { readonly calendar: Calendar; readonly feed: CalendarFeed };

/** The account's calendars, oldest first. Undefined while they load. */
function useCalendars(): Calendar[] | undefined {
  return useLiveQuery(
    useNotebookSpace(),
    async (tx) => (await tx.query("calendars")).toSorted(compareCalendars),
    [],
  );
}

/** Each calendar with its feed, kept current by useCalendarRefresh. Undefined while they load. */
export function useCalendarFeeds(): CalendarWithFeed[] | undefined {
  const calendars = useCalendars();
  const feeds = useStore($feeds);
  // Kept the same between renders, so the day's events are only merged again when something changed
  return useMemo(
    () => calendars?.map((calendar) => ({ calendar, feed: feeds.get(calendar.id) ?? LOADING })),
    [calendars, feeds],
  );
}

/**
 * Keeps every calendar current while the app is in view: fetched on opening
 * and when one is added, then again once REFRESH_AFTER_MS has passed. Nothing
 * is fetched while the app is hidden, such as in a background tab, and coming
 * back to it checks at once. Mounted once, in the root layout.
 */
export function useCalendarRefresh(): void {
  const calendars = useCalendars();
  useEffect(() => {
    if (calendars === undefined) return;
    trackCalendars(calendars);
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      for (const calendar of calendars) void refreshCalendar(calendar);
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    const interval = window.setInterval(refresh, CHECK_EVERY_MS);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(interval);
    };
  }, [calendars]);
}

/**
 * Gives each new calendar a loading feed, and drops the feeds of calendars
 * removed here or on another device, so a feed exists exactly while its
 * calendar does.
 */
function trackCalendars(calendars: readonly Calendar[]): void {
  const feeds = $feeds.get();
  const tracked = new Map(calendars.map(({ id }) => [id, feeds.get(id) ?? LOADING]));
  const unchanged =
    tracked.size === feeds.size && [...tracked].every(([id, feed]) => feeds.get(id) === feed);
  if (!unchanged) $feeds.set(tracked);
}

function setFeed(id: CalendarID, feed: CalendarFeed): void {
  $feeds.set(new Map($feeds.get()).set(id, feed));
}

/** Calendars being fetched, so a check while one loads doesn't send it again. */
const fetching = new Set<CalendarID>();

/** Fetches the calendar unless it was checked within REFRESH_AFTER_MS. */
async function refreshCalendar({ id, link }: Calendar): Promise<void> {
  const feed = $feeds.get().get(id);
  if (feed === undefined || fetching.has(id)) return;
  if (feed.kind !== "loading" && Date.now() - feed.checkedAtMs < REFRESH_AFTER_MS) return;

  fetching.add(id);
  let occurrences: Result<Occurrence[], string>;
  try {
    occurrences = await loadCalendar(link);
  } finally {
    fetching.delete(id);
  }

  // A calendar's link never changes, so only its removal makes the reply stale.
  const current = $feeds.get().get(id);
  if (current === undefined) return;
  const checkedAtMs = Date.now();
  if (occurrences.ok) {
    setFeed(id, { kind: "loaded", occurrences: occurrences.value, checkedAtMs });
    return;
  }
  if (current.kind === "loaded") {
    console.error("Couldn't refresh a calendar; showing the last copy", occurrences.error);
    setFeed(id, { ...current, checkedAtMs });
    return;
  }
  setFeed(id, { kind: "failed", error: occurrences.error, checkedAtMs });
}

/**
 * The calendar's occurrences from the start of last year to the end of next.
 * Tauri's fetch runs in Rust, so it reads feeds the webview's own could not:
 * most calendars' hosts send no CORS headers (docs/decisions/tauri-apps.md).
 * The link is a secret, so it goes to its host alone and is never logged. The
 * error is a sentence to show.
 */
async function loadCalendar(link: string): Promise<Result<Occurrence[], string>> {
  let text: string;
  try {
    const feed = await shellFetch(link, {
      headers: { Accept: "text/calendar" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!feed.ok) return Err(`That calendar didn't load (${feed.status}).`);
    const read = await readCapped(feed, MAX_FEED_BYTES);
    if (read === undefined) return Err("That calendar is too large to show.");
    text = read;
  } catch {
    return Err("Couldn't reach that calendar. Are you online?");
  }
  const year = new Date().getFullYear();
  return readInWorker({
    text,
    fromMs: new Date(year - 1, 0, 1).getTime(),
    toMs: new Date(year + 2, 0, 1).getTime(),
  });
}

const READ_FAILED = "Couldn't read the calendar.";

/**
 * Reads a feed in a worker of its own, which ends once it has replied. A
 * worker that can't start, such as one a content security policy refuses,
 * or that takes too long, fails the read rather than leaving it loading.
 */
function readInWorker(request: ReadRequest): Promise<ReadReply> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./calendar-worker.ts", import.meta.url), { type: "module" });
    } catch (error) {
      console.error("The calendar worker didn't start", error);
      resolve(Err(READ_FAILED));
      return;
    }
    // A feed can hold a rule that never finishes expanding; the worker would spin for good.
    const timeout = setTimeout(() => {
      worker.terminate();
      console.error("The calendar worker took too long");
      resolve(Err(READ_FAILED));
    }, READ_TIMEOUT_MS);
    worker.onmessage = (event: MessageEvent<ReadReply>) => {
      clearTimeout(timeout);
      worker.terminate();
      resolve(event.data);
    };
    worker.onerror = (event) => {
      clearTimeout(timeout);
      worker.terminate();
      console.error("The calendar worker failed", event.message);
      resolve(Err(READ_FAILED));
    };
    worker.postMessage(request);
  });
}
