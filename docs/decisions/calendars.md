# The notebook reads the device's calendars through EventKit

2026-11-15

The notebook shows the selected day's calendar events beside its days. Until now each calendar was a pasted private iCal link, kept in a synced `calendars` collection; the app fetched every feed through Tauri's HTTP plugin every 15 minutes and expanded repeats with `ical.js` in a Web Worker. Users had to find a secret link per calendar, the link synced as a secret, and the HTTP capability had to allow any `https` host.

## Decision

- **The calendars are the device's own, read through EventKit** (`plugins/tauri-plugin-calendar`, in Swift). The notebook's app is iOS's alone (until 2026-12-08 macOS's too, through Rust over `objc2-event-kit`), where the system already syncs every account the user added (iCloud, Google, Exchange, Fastmail, CalDAV) and any calendar subscribed to by link. EventKit expands repeats, works offline and says when anything changes, so there is no feed to fetch, parse or poll.
- **Nothing about calendars syncs.** EventKit's calendar IDs differ on each device, so which calendars show is a switch per calendar kept in the device's `localStorage`. All show until switched off. Records left in the old `calendars` collection stay in spaces unread. The collection stays defined, with only its `id`, so deleting all data still removes them and the private links they hold.
- **A calendar from a link is subscribed to in the Calendar app,** which then shows it like any other. The notebook has no form for links.
- **The HTTP capability allows `earlybird-sync` alone again**, since nothing else is fetched through the plugin.

## Rejected

| Alternative                                                                | Why not                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep iCal links                                                            | A secret per calendar to find, sync and keep out of backups; polling; our own recurrence expansion; any-host HTTP                                                                                                                   |
| Link accounts (Google and Microsoft OAuth, CalDAV for iCloud and Fastmail) | A Google Cloud project with app verification for the calendar scope, a Microsoft Entra registration, tokens to store and refresh, two protocols, and app passwords for iCloud and Fastmail, all for accounts the device already has |

## Consequences

- Each device asks for access once. A denied device shows a line pointing to Privacy & Security.
- Another platform needs its own half of the plugin: Android has `CalendarContract`, much like EventKit. Windows has no store most users' calendars reach, so a Windows build would need links or linked accounts after all.
- The iOS Info plist says why calendars are read.
- The web page has no calendars, so a Mac, which runs the notebook on the web, has none either.
