import EventKit
import Tauri
import WebKit

struct Access: Encodable {
  let kind: String
}

struct CalendarInfo: Encodable {
  let id: String
  let title: String
  let source: String
}

struct EventInfo: Encodable {
  let id: String
  let calendarId: String
  let title: String
  let allDay: Bool
  let startMs: Double
  let endMs: Double
}

struct EventsArgs: Decodable {
  let fromMs: Double
  let toMs: Double
}

struct EventDetailsArgs: Decodable {
  let id: String
  let startMs: Double
}

struct EventDetails: Encodable {
  let location: String?
  let url: String?
  let notes: String?
  let attendees: [Attendee]
}

struct Attendee: Encodable {
  let name: String
  let email: String
  let status: String
  let isCurrentUser: Bool
}

struct WatchArgs: Decodable {
  let onChange: Channel
}

/// The iOS half of the calendar plugin; `src/macos.rs` is the macOS one, with
/// the same commands and replies (README.md).
class CalendarPlugin: Plugin {
  private let store = EKEventStore()
  /// The page's latest `watch` channel. A reloaded page watches again, and
  /// the old page's channel is dropped with it.
  private var onChange: Channel?
  private var observer: NSObjectProtocol?

  @objc public func access(_ invoke: Invoke) {
    invoke.resolve(Access(kind: accessKind()))
  }

  @objc public func requestAccess(_ invoke: Invoke) {
    let done: (Bool, Error?) -> Void = { _, _ in
      invoke.resolve(Access(kind: accessKind()))
    }
    if #available(iOS 17.0, *) {
      store.requestFullAccessToEvents(completion: done)
    } else {
      store.requestAccess(to: .event, completion: done)
    }
  }

  @objc public func calendars(_ invoke: Invoke) {
    let calendars = store.calendars(for: .event).map {
      CalendarInfo(id: $0.calendarIdentifier, title: $0.title, source: $0.source?.title ?? "")
    }
    invoke.resolve(calendars)
  }

  @objc public func events(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(EventsArgs.self)
    let predicate = store.predicateForEvents(
      withStart: Date(timeIntervalSince1970: args.fromMs / 1000),
      end: Date(timeIntervalSince1970: args.toMs / 1000),
      calendars: nil
    )
    let events = store.events(matching: predicate)
      .filter { $0.status != .canceled }
      .map {
        EventInfo(
          id: $0.eventIdentifier ?? "",
          calendarId: $0.calendar?.calendarIdentifier ?? "",
          // Bridged as non-optional, but nil for an event saved without a title.
          title: $0.title ?? "",
          allDay: $0.isAllDay,
          startMs: $0.startDate.timeIntervalSince1970 * 1000,
          endMs: $0.endDate.timeIntervalSince1970 * 1000
        )
      }
    invoke.resolve(events)
  }

  @objc public func eventDetails(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(EventDetailsArgs.self)
    guard
      let event = occurrence(id: args.id, startMs: args.startMs)
        ?? store.event(withIdentifier: args.id)
    else {
      invoke.reject("There's no such event")
      return
    }
    invoke.resolve(
      EventDetails(
        location: event.location,
        url: event.url?.absoluteString,
        notes: event.notes,
        attendees: (event.attendees ?? []).map(attendee)
      ))
  }

  /// The occurrence starting at `startMs`. For a repeating event,
  /// `event(withIdentifier:)` gives the series' first, not one edited on its own.
  private func occurrence(id: String, startMs: Double) -> EKEvent? {
    let start = Date(timeIntervalSince1970: startMs / 1000)
    let predicate = store.predicateForEvents(
      withStart: start, end: start.addingTimeInterval(1), calendars: nil)
    return store.events(matching: predicate).first {
      $0.eventIdentifier == id && abs($0.startDate.timeIntervalSince(start)) < 0.5
    }
  }

  @objc public func watch(_ invoke: Invoke) throws {
    onChange = try invoke.parseArgs(WatchArgs.self).onChange
    if observer == nil {
      observer = NotificationCenter.default.addObserver(
        forName: .EKEventStoreChanged, object: store, queue: .main
      ) { [weak self] _ in
        self?.onChange?.send(JsonValue.dictionary([:]))
      }
    }
    invoke.resolve()
  }
}

/// Matched by raw value: `fullAccess` and `writeOnly` are iOS 17 cases, and
/// before iOS 17 `authorized` has fullAccess's value. Write-only access can't
/// read events, so it counts as denied.
private func accessKind() -> String {
  switch EKEventStore.authorizationStatus(for: .event).rawValue {
  case 0: return "not-determined"
  case 1: return "restricted"
  case 3: return "granted"
  default: return "denied"
  }
}

private func attendee(_ participant: EKParticipant) -> Attendee {
  let url = participant.url
  return Attendee(
    name: participant.name ?? "",
    // A participant's address is a `mailto:` URL; any other kind has none.
    email: url.scheme == "mailto" ? (url as NSURL).resourceSpecifier ?? "" : "",
    status: attendeeStatus(participant.participantStatus),
    isCurrentUser: participant.isCurrentUser
  )
}

private func attendeeStatus(_ status: EKParticipantStatus) -> String {
  switch status {
  case .accepted: return "accepted"
  case .declined: return "declined"
  case .tentative: return "tentative"
  case .pending: return "pending"
  default: return "unknown"
  }
}

@_cdecl("init_plugin_calendar")
public func initPlugin() -> Plugin {
  return CalendarPlugin()
}
