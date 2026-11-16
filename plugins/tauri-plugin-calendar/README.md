# tauri-plugin-calendar

The device's calendars, read through EventKit, for the page of a studio Tauri
app ([calendars](../../docs/decisions/calendars.md)). The iOS half is Swift
(`ios/Sources/CalendarPlugin.swift`) and the macOS half is Rust over
`objc2-event-kit` (`src/macos.rs`). Both have the same commands and replies.
The page's half is `apps/notebook/src/calendar/calendar-native.ts`.

An app depends on this crate for iOS and macOS, registers
`tauri_plugin_calendar::init()`, allows `calendar:default` in its capability,
and says why it reads calendars with `NSCalendarsFullAccessUsageDescription`
(and `NSCalendarsUsageDescription`, for macOS 13 and iOS 16 and older) in its
Info plists. A sandboxed macOS build also needs the
`com.apple.security.personal-information.calendars` entitlement. See
`apps/notebook/src-tauri`.

## Commands

| Command          | Takes              | Replies                                                                           |
| ---------------- | ------------------ | --------------------------------------------------------------------------------- |
| `access`         |                    | `{ kind }`: `granted`, `denied`, `not-determined` or `restricted`                 |
| `request_access` |                    | The same, once the user answers. Only the first request asks                      |
| `calendars`      |                    | `[{ id, title, source }]`: each event calendar, `source` being its account's name |
| `events`         | `fromMs`, `toMs`   | `[{ id, calendarId, title, allDay, startMs, endMs }]`: occurrences in the range   |
| `event_details`  | `id`, `startMs`    | `{ location, url, notes, attendees: [{ name, email, status, isCurrentUser }] }`   |
| `watch`          | `onChange` channel | Nothing. Sends on the channel whenever the calendars or their events change       |

## Requirements

- Repeating events come as one occurrence each, as EventKit expands them; cancelled ones are left out
- A range longer than four years is cut to its first four, as EventKit does
- An all-day event ends as EventKit gives it, at 23:59:59 on its last day; the page moves that to midnight
- An event with no title has an empty one, and one with no identifier an empty `id`
- An event's details are those of its occurrence starting at `startMs`, which may have been edited on its own, or else its series'; one that's gone fails
- An attendee's `status` is `accepted`, `declined`, `tentative`, `pending` or `unknown`; `email` is empty unless EventKit gives a `mailto:` address
- Write-only access counts as `denied`, since it reads nothing
- A change made on this device, synced from elsewhere, or access being granted is sent on the latest channel `watch` was given; a reloaded page watches again
