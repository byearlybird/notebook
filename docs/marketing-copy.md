# Notebook: what the landing page can say

For one page at byearlybird.com/notebook. Checked against version 0.7.1.

Anything in [NEEDS: ...] is still to be filled in.

## 1. The facts

### What the app does today

| Area               | What's true                                                                                                                                                                                                         | Proof                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Notes              | The app opens on Home, at today. Each day has its own list. You type a line and it's filed under that day. Lines can nest, be dragged, and be bold, italic or struck through.                                       | `src/app/router.ts`, `src/home/daily-notes-view.tsx`, `src/editor/style-tools.tsx`       |
| Any day            | You can scroll to past and future days, or pick one in the month calendar.                                                                                                                                          | `src/home/days-view.tsx`, `src/shared/month-calendar.tsx`                                |
| Pins               | A pinned note or task stays in the sidebar on wide screens, and shows when Search opens.                                                                                                                            | `src/app/nav-pinned.tsx`, `src/search/search-palette.tsx`                                |
| Tasks              | Any line can be a task. Tasks shows every open one, under Today, Past and Upcoming.                                                                                                                                 | `src/editor/entry-toolbar.tsx`, `src/tasks/tasks-view.tsx`                               |
| Old tasks          | An unfinished task **stays on its own day**. It shows under Past in Tasks. Review goes through them one by one: Move to today, Move to date, Complete, Delete or Skip. "Move the rest to today" does it in one tap. | `src/tasks/task-review-sheet.tsx`                                                        |
| Habits             | You add a habit with a name and one of 12 icons, then tap its icon on a day. You see a month view, and days done per week for 12 weeks.                                                                             | `src/habits/habits-view.tsx`, `src/libs/habits/habit-schema.ts`                          |
| Search             | Finds words in every note and task in the open notebook, and opens the day. It doesn't search other notebooks, habits, recaps or events.                                                                            | `src/search/search-palette.tsx`, `src/libs/entries/entry-search.ts`                      |
| Notebooks          | You can keep several. Each has its own notes, tasks, habits and calendars. You start with one.                                                                                                                      | `src/settings/settings-sheet.tsx`, `src/notebooks/manage-notebooks.tsx`                  |
| Calendars          | Shows events from iCloud or Fastmail beside your notes. View only. Needs an account and an app password from that provider. No Google or Outlook.                                                                   | `src/calendar/calendar-panel.tsx`, `server/caldav.ts`                                    |
| Weekly recap       | When a week ends, you can tap Recap to get a short paragraph about it. Never runs by itself. Works signed out, needs internet.                                                                                      | `src/recaps/recap-slot.tsx`, `src/libs/recaps/recap-week.ts`, `server/ai/recap.ts`       |
| Offline            | Notes, tasks, habits and search work offline. Recaps and fresh calendar events don't. Events aren't saved on the device, so they're gone if you reopen the app offline.                                             | `build-service-worker.ts`, `src/db.ts`, `src/calendar/calendar-store.ts`                 |
| Sign-in            | Optional. The first screen offers "Not now". An account (email and password) adds sync and calendars.                                                                                                               | `src/account/account-panel.tsx`                                                          |
| Forgotten password | You can't reset it yourself. You contact support for a link, and need the recovery code you saved at sign-up. Without the code, your synced notes can't be recovered.                                               | `src/account/sign-in-form.tsx`, `src/account/create-account-form.tsx`, Starling's README |
| Encryption         | With an account, what you write is encrypted on your device before it syncs. Signed out, it's stored on your device unencrypted by Notebook.                                                                        | `src/records.ts`, `@byearlybird/starling-client` README                                  |
| Export             | Notes, tasks and habits to one Markdown file, per notebook. Not recaps or events.                                                                                                                                   | `src/backup/notebook-markdown.ts`                                                        |
| Backup             | Saves and restores one notebook as a file: notes, tasks, habits and recaps. Not calendar accounts. The file isn't encrypted.                                                                                        | `src/libs/backup/backup-actions.ts`                                                      |
| Platforms          | Web: Safari 18.2, Chrome 140 or Firefox 133, and later. Mac: Apple silicon, macOS 15.2 and later. iPhone: iOS 18.2 and later, TestFlight only.                                                                      | `README.md`, `src-tauri/tauri.conf.json`, `.github/workflows/`                           |
| Open source        | The code is public, under Apache 2.0.                                                                                                                                                                               | `LICENSE`                                                                                |

**Not in the app:** tags, folders, templates, reminders, notifications, images, attachments, or sharing with other people.

### What leaves the device

| When                     | What's sent                                                                                                                              | Where                                                             | Who can read it                                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Signed out, writing      | Nothing you write                                                                                                                        | Nowhere                                                           | Only someone using your device                                                                                                |
| Sign-up                  | Your email, a key made from your password, and two locked copies of your encryption key. Never the password.                             | Our server (Starling, on Railway, in the US)                      | We see your email. We can't open the locked keys without your password or recovery code.                                      |
| Sync: what you write     | Note and task text, habit names and icons, recaps, notebook names, calendar logins                                                       | Our server, encrypted                                             | Only you                                                                                                                      |
| Sync: the rest           | Dates, pins, nesting, order, folding, which lines are tasks and which are done, which days a habit was done, and when things sync        | Our server, **not encrypted**                                     | We can                                                                                                                        |
| Recap, only when you tap | The whole week's notes and tasks, plus habit names and counts, as plain text. Not your account.                                          | Our server, then OpenAI                                           | Our server handles it and doesn't store it. OpenAI is told not to store it, but its abuse logs may keep it for up to 30 days. |
| Calendars, if linked     | Your calendar email and app password going out, and your events coming back, as plain text. About every 5 minutes while the app is open. | Our server, then iCloud or Fastmail                               | Our server handles it. The code doesn't store or log it.                                                                      |
| Delete a notebook        | It's removed from your devices                                                                                                           | Our server keeps the encrypted copy until you delete your account | We can't read what you wrote                                                                                                  |

Proof: `src/records.ts`, `src/libs/notebooks/notebook-list.ts`, `src/client.ts`, `src/recaps/recapping.ts`, `server/ai/recap.ts`, `src/calendar/calendar-store.ts`, `server/caldav.ts`, `.railway/railway.ts`, Starling's README. The code has no analytics or tracking.

**So the page can't say** "nobody can read your notes", "your notes never leave your device" or "we can't see anything". It can say: "We can't read the notes you sync."

## 2. The positioning

### What people use today

This is judgment, not research. No users were interviewed.

| Instead of Notebook                  | Why they pick it                                | Where it lets them down                                             |
| ------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------- |
| Paper notebook                       | Open it and write. The date is the only filing. | No search. Old to-dos get copied by hand. It's not always with you. |
| Apple Notes, Google Keep             | Free and already there                          | One growing pile. Notes and to-dos drift apart.                     |
| Notion, Obsidian                     | Can become anything                             | You have to build it first, then keep it tidy.                      |
| To-do apps such as Todoist or Things | Good at tasks                                   | Your thoughts live somewhere else.                                  |
| Texts to yourself, sticky notes      | Fastest of all                                  | Things get lost.                                                    |
| Nothing                              | No effort at all                                | You forget, and feel behind.                                        |

**The real rival is the paper notebook, or nothing.** This reader has already quit the apps.

### What Notebook has that those don't

| What it has                                 | Why you'd care                                    |
| ------------------------------------------- | ------------------------------------------------- |
| The day is the filing system                | You never decide where a note goes                |
| Notes and tasks are lines on the same page  | You don't pick an app before you have the thought |
| Tasks gathers every open to-do by itself    | You don't copy old lists forward                  |
| No account needed to start                  | You can try it before you commit to anything      |
| What you write is encrypted before it syncs | You can be honest in it                           |

None of these is unique alone. Together they make the case: **it asks less of you than any other notes app, and still finds things later.**

### The choice

- **One reader:** someone who has quit two or three notes apps, and now uses scraps, texts to themselves, or nothing. They think they're bad at this.
- **One big idea:** no upkeep.
- **One promise:** you write it down, and that's the whole job.
- **One button:** "Start today", which opens notebook.byearlybird.com.

**Why the web for the button:** it works on most devices, with no install or account. The Mac app can be a small text link under it. The iPhone app can't be linked until you have a public TestFlight or App Store link.

**The catch:** notes written signed out stay in that browser. Safari can clear a site's data after 7 days without a visit, unless it's on the Home Screen. Someone who starts, drifts off and comes back could find their notes gone, and this reader is the type to drift off. Fix or explain this before sending people there.

### Where "no upkeep" is weak

- **Old tasks still need a decision.** They don't move by themselves. Say "nothing gets lost", not "nothing to do".
- **Habits take a tap a day.** That's close to the chore this reader quit, so keep habits low on the page.
- **Notebooks are a form of filing.** They're optional, so leave them out or mention them once.
- **The recovery code is a chore.** It only matters once you sign up. Be upfront about it under Questions.

## 3. The page

The tone is kind, plain and a little funny. The readers are everyday people, not tech people. Say what they can do, not how it works: no servers, file formats or vendor names.

The copy is in `site/page.tsx`. Each section has one job:

1. **Hero:** name the problem, answer it, and get the click.
2. **Problem:** show them you know why they quit.
3. **Features and steps:** show how the app takes the upkeep away.
4. **Privacy:** earn enough trust that they'd write something honest. The privacy policy (`site/privacy-policy.tsx`) is short on purpose. The full list of what the server can see is in "What leaves the device" above, so update both when that changes.
5. **Questions:** clear the last doubts before the click.
6. **Close:** one last nudge, and the same button.

## Open questions

1. The first thing "Start today" shows is a "Sign in" box. Should new visitors skip it, so the page's "no account needed" holds up?
2. Should the app warn people in Safari that notes without an account can be cleared? The page does, but few will read that far.
3. Who counts as an early adopter, and what do they pay? The page promises them less than the planned $29 a year. The code has no payments, and we have no record of people who use it without an account.
4. Why did you make it? A sentence or two in your own words would help the "Who makes it?" answer.
5. Should the app give hello@byearlybird.com too? It says "Contact support" but shows no address.
6. Is there a public TestFlight link? [NEEDS: link, or leave iPhone out]
7. Should connecting a calendar say that its login and events pass through our server unlocked? The privacy policy doesn't.

## Claims not proven

- **Safari clearing notes after 7 days.** This is [WebKit's stated rule](https://webkit.org/tracking-prevention/). It wasn't tested with Notebook.
- **That Railway keeps no record of requests.** The app's code doesn't log them, but the host's own logs weren't checked.
- **That recaps aren't used to train AI.** [OpenAI's terms](https://developers.openai.com/api/docs/guides/your-data) say so unless the account opts in to sharing data. The account's setting wasn't checked.
- **That sync, calendars and recaps work in the Mac app.** The code is there, but nobody has confirmed them in the released app.
- **The weaknesses of other apps.** They're general knowledge, so don't name rivals on the page without checking.
