# 0006. The apps are installable web pages

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

For a month the notebook and Plates shipped as Tauri apps for iOS: the same React page, bundled and shown in the system webview. By the end nothing they did needed the shell. Records had moved to a file in OPFS, which a browser has too, and calendars to CalDAV through the server. What the shell still gave was haptics and a keyboard with no accessory bar, at the cost of a Rust and Xcode build, TestFlight releases and a second way to reach the server.

## Decision

We will ship each app as a web page that installs to a home screen and opens offline, served by its own Worker on its own domain. That Worker forwards `/api/` to `earlybird-sync` over a service binding, naming its app in the `earlybird-app` header, so the page only ever calls its own origin.

## Alternatives

- **Tauri iOS apps, alone or beside the pages.** A native build, TestFlight, capabilities and plugins of our own, for haptics and a plainer keyboard. Keeping both meant two ways to reach the server to test and a platform split in each app.
- **A native shell that loads the app's website.** It is the web app in a frame, and its first launch needs a network.
- **The page calling the sync server on its own domain.** A cross-origin request needs CORS on every route, and WebKit withholds the cookie.

## Consequences

- Updates ship on merge, with no build to upload or review to wait for. An open or installed page asks before reloading into a new version.
- Requests are same-origin, so the session stays in an `HttpOnly` cookie, the server needs no CORS, and no token is readable by a script. Trusting the `earlybird-app` header is safe, since it only chooses which of the session's own spaces a request reaches.
- The content security policy can hold the page to its own origin and the ai Worker.
- Records, key and session live in the browser's storage for the origin, which a browser may clear. Safari clears a site's data after seven days without a visit, and exempts a page added to the home screen, so the apps are meant to be installed. What had synced comes back on signing in; what had not is lost.
- A home-screen app has storage apart from the same site in Safari, so signing in happens once in each.
- No haptics, and the keyboard shows Safari's accessory bar.
- A preview build on another origin has its own storage and no way to the sync server, so previews run signed out.

## Revisit when

- An app needs something iOS gives only to native apps.
- Browsers clearing site storage costs people records they had not synced.
