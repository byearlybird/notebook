# 0008. The notebook reads iCloud and Fastmail calendars over CalDAV

- **Status:** Accepted. Where the route lives is superseded by [0011](0011-an-apps-own-routes-live-in-its-worker.md)
- **Date:** 2026-12-08

## Context

The notebook shows a day's calendar events beside its notes. They were read from the device's calendars through EventKit on iOS, with nothing synced. A web page has no device calendars, so a Mac running the page showed no events, and a second way to read calendars on the web would have meant two implementations to keep.

## Decision

We will read calendars one way on every platform: from an iCloud or Fastmail account over CalDAV, with an app-specific password. The account is a synced record, sealed with the account's key like any other, and requests reach the providers through a route on `earlybird-sync` that serves only signed-in notebook users, reaches only those providers' hosts and stores nothing. Google and Outlook are not supported.

## Alternatives

- **EventKit on iOS beside CalDAV on the web.** Two implementations of one feature, and different calendars on each of a person's devices.
- **Pasted iCal links.** Tried first. A secret per calendar to find and sync, and every feed polled.
- **Linking Google and Microsoft accounts with OAuth.** A Google Cloud project with app verification for the calendar scope, a Microsoft Entra registration, and tokens to store and refresh.
- **`tsdav` for the CalDAV requests.** A dependency for a handful of requests written by hand; `ical.js` was needed for the events either way.

## Consequences

- An account is linked once and shows on every device, with which calendars to show synced too.
- The route exists because neither provider answers CORS, so a browser can't call them itself.
- `earlybird-sync` sees the app password and events in transit, which it never does with the rest of a person's data. It keeps neither.
- Backups leave the calendar account out, since a backup file isn't sealed.
- Calendars need a signed-in account. The device's calendars needed none.
- Google, Outlook and subscribed calendars are gone, as are offline events and instant updates: a change shows after the next read.
- Recurrence, time zones and each provider's quirks are the notebook's to handle.

## Revisit when

- People ask for Google or Outlook calendars often enough to justify registering and verifying OAuth apps.
- iCloud or Fastmail answer CORS, which would let the page call them without the server seeing the password.
