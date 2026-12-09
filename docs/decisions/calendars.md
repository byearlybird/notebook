# The notebook reads iCloud and Fastmail calendars over CalDAV

2026-12-08

The notebook shows the selected day's calendar events beside its days. They were read on iOS through EventKit (`plugins/tauri-plugin-calendar`), with nothing synced. When the Mac app went, Macs ran the web page, which has no device calendars, so a Mac showed no events. A second way to read calendars on the web would have meant two implementations to keep.

## Decision

- **One implementation for iOS and the web: an iCloud or Fastmail account, read over CalDAV with an app-specific password.** It's linked in Settings and kept as a `calendarAccounts` record, synced and sealed with the account's key like every record, so it's linked once for every device and earlybird-sync stores the app password unread. Backups leave it out, since a backup file isn't sealed. Which calendars show is a switch on the record, so it syncs too.
- **Both platforms reach the providers through `POST /api/caldav` on `earlybird-sync`** (`apps/sync/src/caldav.ts`). A browser can't call iCloud or Fastmail itself, as neither answers CORS, and iOS takes the same path rather than a second one. The route serves signed-in notebook users only, reaches only iCloud's and Fastmail's CalDAV hosts, follows their redirects itself, checking each, and stores nothing.
- **The requests are written by hand, and `ical.js` reads the events.** Discovery is three `PROPFIND`s when an account is linked and again once each launch; events are one `REPORT` per shown calendar, from three months back to a year ahead. Repeats are expanded with `ical.js` in a Web Worker. The reads happen on opening, when an account or switch changes, every five minutes, and on coming back to the app.
- **Google and Outlook are not supported.** Each needs an OAuth app with verification for the calendar scope.
- **Records left in the old `calendars` collection stay in spaces unread.** Nobody used them, and nothing defines the collection.

## Rejected

| Alternative                                    | Why not                                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Keep EventKit on iOS beside CalDAV on the web  | Two implementations of one feature, and different calendars on each of a user's devices                      |
| iOS calling the providers directly             | A second transport to keep for the one platform that could                                                   |
| `tsdav` for the CalDAV requests                | A dependency for a few requests; `ical.js` was needed anyway                                                 |
| Pasted iCal links                              | A secret per calendar to find and sync, and polling every feed; tried until 2026-11-15                       |
| Link Google and Microsoft accounts too (OAuth) | A Google Cloud project with app verification, a Microsoft Entra registration and tokens to store and refresh |

## Consequences

- earlybird-sync sees the app password and events in transit, which the rest of Starling never does with a user's data. It keeps neither.
- Calendars need a signed-in account; EventKit's needed none.
- iOS gives up Google, Outlook and subscribed calendars, offline events and instant updates: a change shows within five minutes, or on coming back to the app.
- Recurrence, time zones and each provider's quirks are the notebook's to handle.
