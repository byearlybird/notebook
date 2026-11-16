//! The macOS half of the calendar plugin, with the same commands and replies
//! as `ios/Sources/CalendarPlugin.swift`.
//!
//! One `EKEventStore` serves every command and must stay alive for change
//! notifications. It isn't thread-safe, so it lives on the main thread and
//! each command runs its EventKit calls there, waiting for the reply off it.

use std::cell::OnceCell;
use std::ptr::NonNull;
use std::sync::Mutex;
use std::sync::mpsc::{Sender, channel};

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Bool, NSObjectProtocol, ProtocolObject};
use objc2::{msg_send, sel};
use objc2_event_kit::{
    EKAuthorizationStatus, EKEntityType, EKEvent, EKEventStatus, EKEventStore,
    EKEventStoreChangedNotification, EKParticipant, EKParticipantStatus,
};
use objc2_foundation::{NSDate, NSError, NSNotification, NSNotificationCenter, NSString, NSURL};
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};

thread_local! {
    static STORE: Retained<EKEventStore> = unsafe { EKEventStore::new() };
    static OBSERVER: OnceCell<Retained<ProtocolObject<dyn NSObjectProtocol>>> =
        const { OnceCell::new() };
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Access {
    Granted,
    Denied,
    NotDetermined,
    Restricted,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarInfo {
    id: String,
    title: String,
    source: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventInfo {
    id: String,
    calendar_id: String,
    title: String,
    all_day: bool,
    start_ms: f64,
    end_ms: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventDetails {
    location: Option<String>,
    url: Option<String>,
    notes: Option<String>,
    attendees: Vec<Attendee>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Attendee {
    name: String,
    email: String,
    status: AttendeeStatus,
    is_current_user: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum AttendeeStatus {
    Accepted,
    Declined,
    Tentative,
    Pending,
    Unknown,
}

/// The page's latest `watch` channel. A reloaded page watches again, and the
/// old page's channel is dropped with it.
#[derive(Default)]
pub struct Watcher(Mutex<Option<Channel<()>>>);

#[tauri::command]
pub async fn access<R: Runtime>(app: AppHandle<R>) -> Result<Access, String> {
    on_main(&app, |reply| {
        let _ = reply.send(access_kind());
    })
    .await
}

#[tauri::command]
pub async fn request_access<R: Runtime>(app: AppHandle<R>) -> Result<Access, String> {
    on_main(&app, |reply| {
        let done = RcBlock::new(move |_granted: Bool, _error: *mut NSError| {
            let _ = reply.send(access_kind());
        });
        STORE.with(|store| unsafe {
            // macOS 14 split access into full and write-only; before it there is only one kind.
            if store.respondsToSelector(sel!(requestFullAccessToEventsWithCompletion:)) {
                store.requestFullAccessToEventsWithCompletion(RcBlock::as_ptr(&done));
            } else {
                #[allow(deprecated)]
                store.requestAccessToEntityType_completion(
                    EKEntityType::Event,
                    RcBlock::as_ptr(&done),
                );
            }
        });
    })
    .await
}

#[tauri::command]
pub async fn calendars<R: Runtime>(app: AppHandle<R>) -> Result<Vec<CalendarInfo>, String> {
    on_main(&app, |reply| {
        let calendars = STORE.with(|store| unsafe {
            store
                .calendarsForEntityType(EKEntityType::Event)
                .iter()
                .map(|calendar| CalendarInfo {
                    id: calendar.calendarIdentifier().to_string(),
                    title: calendar.title().to_string(),
                    source: calendar
                        .source()
                        .map(|source| source.title().to_string())
                        .unwrap_or_default(),
                })
                .collect()
        });
        let _ = reply.send(calendars);
    })
    .await
}

#[tauri::command]
pub async fn events<R: Runtime>(
    app: AppHandle<R>,
    from_ms: f64,
    to_ms: f64,
) -> Result<Vec<EventInfo>, String> {
    on_main(&app, move |reply| {
        let events = STORE.with(|store| unsafe {
            let start = NSDate::dateWithTimeIntervalSince1970(from_ms / 1000.0);
            let end = NSDate::dateWithTimeIntervalSince1970(to_ms / 1000.0);
            let predicate = store.predicateForEventsWithStartDate_endDate_calendars(&start, &end, None);
            store
                .eventsMatchingPredicate(&predicate)
                .iter()
                .filter(|event| event.status() != EKEventStatus::Canceled)
                .map(|event| event_info(&event))
                .collect()
        });
        let _ = reply.send(events);
    })
    .await
}

#[tauri::command]
pub async fn event_details<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    start_ms: f64,
) -> Result<EventDetails, String> {
    on_main(&app, move |reply| {
        let details = STORE.with(|store| unsafe {
            occurrence(store, &id, start_ms)
                .or_else(|| store.eventWithIdentifier(&NSString::from_str(&id)))
                .map(|event| event_details_of(&event))
        });
        let _ = reply.send(details);
    })
    .await?
    .ok_or_else(|| "There's no such event".to_string())
}

#[tauri::command]
pub async fn watch<R: Runtime>(
    app: AppHandle<R>,
    watcher: State<'_, Watcher>,
    on_change: Channel<()>,
) -> Result<(), String> {
    *watcher.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(on_change);
    let observing = app.clone();
    on_main(&app, move |reply| {
        OBSERVER.with(|observer| {
            observer.get_or_init(|| STORE.with(|store| observe(store, observing)));
        });
        let _ = reply.send(());
    })
    .await
}

/// The occurrence starting at `start_ms`. For a repeating event,
/// `eventWithIdentifier:` gives the series' first, not one edited on its own.
unsafe fn occurrence(store: &EKEventStore, id: &str, start_ms: f64) -> Option<Retained<EKEvent>> {
    unsafe {
        let start = NSDate::dateWithTimeIntervalSince1970(start_ms / 1000.0);
        let end = NSDate::dateWithTimeIntervalSince1970(start_ms / 1000.0 + 1.0);
        let predicate = store.predicateForEventsWithStartDate_endDate_calendars(&start, &end, None);
        store.eventsMatchingPredicate(&predicate).iter().find(|event| {
            event.eventIdentifier().is_some_and(|event_id| event_id.to_string() == id)
                && (event.startDate().timeIntervalSince1970() * 1000.0 - start_ms).abs() < 500.0
        })
    }
}

fn access_kind() -> Access {
    match unsafe { EKEventStore::authorizationStatusForEntityType(EKEntityType::Event) } {
        EKAuthorizationStatus::NotDetermined => Access::NotDetermined,
        EKAuthorizationStatus::Restricted => Access::Restricted,
        // Before macOS 14, `Authorized` has this value.
        EKAuthorizationStatus::FullAccess => Access::Granted,
        // Write-only access can't read events.
        _ => Access::Denied,
    }
}

unsafe fn event_info(event: &EKEvent) -> EventInfo {
    // Bound as non-null, but nil for an event saved without a title, which
    // the binding would panic on.
    let title: Option<Retained<NSString>> = unsafe { msg_send![event, title] };
    unsafe {
        EventInfo {
            id: event
                .eventIdentifier()
                .map(|id| id.to_string())
                .unwrap_or_default(),
            calendar_id: event
                .calendar()
                .map(|calendar| calendar.calendarIdentifier().to_string())
                .unwrap_or_default(),
            title: title.map(|title| title.to_string()).unwrap_or_default(),
            all_day: event.isAllDay(),
            start_ms: event.startDate().timeIntervalSince1970() * 1000.0,
            end_ms: event.endDate().timeIntervalSince1970() * 1000.0,
        }
    }
}

unsafe fn event_details_of(event: &EKEvent) -> EventDetails {
    unsafe {
        EventDetails {
            location: event.location().map(|location| location.to_string()),
            url: event.URL().and_then(|url| url.absoluteString()).map(|url| url.to_string()),
            notes: event.notes().map(|notes| notes.to_string()),
            attendees: event
                .attendees()
                .map(|attendees| attendees.iter().map(|attendee| attendee_of(&attendee)).collect())
                .unwrap_or_default(),
        }
    }
}

unsafe fn attendee_of(participant: &EKParticipant) -> Attendee {
    unsafe {
        Attendee {
            name: participant.name().map(|name| name.to_string()).unwrap_or_default(),
            email: email_of(&participant.URL()),
            status: match participant.participantStatus() {
                EKParticipantStatus::Accepted => AttendeeStatus::Accepted,
                EKParticipantStatus::Declined => AttendeeStatus::Declined,
                EKParticipantStatus::Tentative => AttendeeStatus::Tentative,
                EKParticipantStatus::Pending => AttendeeStatus::Pending,
                _ => AttendeeStatus::Unknown,
            },
            is_current_user: participant.isCurrentUser(),
        }
    }
}

/// A participant's address, from its `mailto:` URL; empty for any other kind.
fn email_of(url: &NSURL) -> String {
    let is_mailto = url.scheme().is_some_and(|scheme| scheme.to_string() == "mailto");
    if !is_mailto {
        return String::new();
    }
    url.resourceSpecifier()
        .map(|address| address.to_string())
        .unwrap_or_default()
}

/// Sends on the page's channel whenever the store's calendars or events
/// change, here or synced from elsewhere, or access is granted.
fn observe<R: Runtime>(
    store: &EKEventStore,
    app: AppHandle<R>,
) -> Retained<ProtocolObject<dyn NSObjectProtocol>> {
    let changed = RcBlock::new(move |_notification: NonNull<NSNotification>| {
        let watcher = app.state::<Watcher>();
        let channel = watcher.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        // Fails only once the page is gone; a new page watches again.
        if let Some(channel) = channel.as_ref() {
            let _ = channel.send(());
        }
    });
    let store: &AnyObject = store.as_ref();
    unsafe {
        NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
            Some(EKEventStoreChangedNotification),
            Some(store),
            None,
            &changed,
        )
    }
}

/// Runs `run` on the main thread, where the store lives, and waits off it for
/// what `run` sends, which may come later from a completion handler.
async fn on_main<R: Runtime, T: Send + 'static>(
    app: &AppHandle<R>,
    run: impl FnOnce(Sender<T>) + Send + 'static,
) -> Result<T, String> {
    let (reply, replied) = channel();
    app.run_on_main_thread(move || run(reply))
        .map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || replied.recv())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|_| "EventKit didn't reply".to_string())
}
