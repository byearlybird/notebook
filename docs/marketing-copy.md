# Notebook: landing page copy

For one page at byearlybird.com/notebook. Checked against version 0.7.1.

**Status:** draft copy, ready for review. Anything in [NEEDS: ...] is for you to fill in.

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

### 1. Hero

**Job:** name the problem, answer it, and get the click.

- Heading: **Keep quitting notes apps?**
- Answer: Write it down. That's the whole job.
- Body: Notebook gives you a fresh page every day for notes and tasks. You write. It remembers where things are.
- Button: Start today (opens notebook.byearlybird.com)
- Under the button: No account needed. Or [get the Mac app](https://github.com/byearlybird/notebook/releases/latest).

**Why:** it opens with the reader's own problem, then answers in one line.

### 2. Problem

**Job:** show them you know why they quit.

**Heading:** You've been here before.

**Body:**

You made the folders. You picked the tags. There may have been a color system.

Then you got busy and missed a week. Opening the app felt like being behind, so you stopped opening it.

### 3. Features

**Job:** show how the app takes the upkeep away. Each sits beside a picture of it.

**Today: Every thought already has a place.**
Notebook opens to today. Dinner plans, a work thing, what the vet said: it all goes on the same page, saved under the day you wrote it.

**Review: Catch up on old tasks, one at a time.**
Review shows you each one you didn't get to. Do it, move it, skip it or delete it. Deleting counts as progress.

**Search: Find it later without filing it now.**
You had great soup somewhere in October. Type "soup" in Search to see every note and task that mentions it, and the day you wrote each one.

**Habits: Skip a week. Nothing nags you.**
You won't get reminders, and there's no streak to break. Go on vacation. Today's page will be ready when you're back.

**Smaller features, under "There's more, if you want it."**

- Recap: Tap it for a short look back at your week.
- Calendar: See your calendar next to your notes.
- Notebooks: Keep work and home apart, if that helps.
- Works offline: Write on a plane, in a basement or at the cabin.
- Yours to keep: Save everything you wrote as Markdown, a plain text file.
- Phone and computer: Use it in your browser, or get the Mac app.

**Steps, under "How to use a notebook"**

1. Open today's page: Tap Start today, then "Not now" if it asks you to sign in.
2. Write something: Anything. "Buy milk" counts.
3. Close it: It's saved. Go do something else.

### 4. Privacy

**Job:** earn enough trust that they'd write something honest.

**Heading:** We can't read the notes you sync.

**Body:** When you make an account, your notes are locked before they reach us. We can't open them, even if we're curious.

**Small line:** The one exception is Recap. When you tap it, an AI service reads that week's notes, tasks and habits to write your recap. It never runs by itself.

The full list of what the server can see, and how calendars work, belongs in the privacy policy. The facts for it are in "What leaves the device" above.

**Link:** Privacy policy [NEEDS: link]

### 5. Questions

**Job:** clear the last doubts before the click.

**Heading:** Questions

**Do I have to sign up?**
No. Tap "Not now" and start writing. Your notes stay in that one browser or app. Make an account when you want them on your other devices.

If you use Safari, make an account soon. Safari can clear your notes if you don't visit for seven days. With an account, you can sign in and get them back.

**Does it work offline?**
Yes. Once you've opened it, you can write, check off tasks and search with no internet. If you have an account, your other devices catch up when you're back online. Recap and calendar updates need internet.

**What can I use it on?**
Any computer or phone with an up-to-date browser. There's also a Mac app, for up-to-date Macs with an M1 chip or newer. iPhone app: [NEEDS: public link, or leave this line out].

**Can I take my notes with me?**
Yes. You can save your notes, tasks and habits as Markdown, a plain text file, any time.

**What does it cost?**
It's free right now. Someday we plan to charge about $29 a year, but we won't ask for money until we're confident it's worth it.

If you're here before then, you'll get a lower price. We're called Early Bird, so it seemed only fair.

**What if I forget my password?**
You'll get a recovery code when you sign up. Keep it somewhere safe. If you forget your password, you'll need that code to open your notes, and we can't look it up for you.

**Who makes it?**
Early Bird Studio, LLC. Or rather, me. I'm Nick Murphy.

Found a problem, or have an idea? Write to me at hello@byearlybird.com.

### 6. Close

**Job:** one last nudge, and the same button.

**Heading:** Today's page is ready.

**Body:** Start with one line. You don't need an account.

**Button:** Start today (opens notebook.byearlybird.com)

**Footer:** Made with ☕️ in Chicago, IL

### What happened to the earlier lines

| Line                                    | Verdict | Why                                                                                                      |
| --------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------- |
| For everyone who's quit a notes app.    | Improve | It picks out the reader, but doesn't say what this is.                                                   |
| Open. Write. Move on.                   | Cut     | One punchy line is enough, and the main heading is it.                                                   |
| It was never you. It was the app.       | Cut     | "Not you, but the app" is a worn-out pattern. The body shows it better.                                  |
| Every thought already has a place.      | Keep    | True: the place is today. It's the big idea as a benefit.                                                |
| Yesterday's loose ends follow you.      | Cut     | Not true. Unfinished tasks stay on their day until you move them. The Review line says what does happen. |
| Write like nobody's reading. Nobody is. | Cut     | Not true for recaps, which OpenAI reads. One false line here would sink the whole privacy section.       |
| Button: Start today                     | Keep    | It's short, and it's what happens: today's page opens.                                                   |

## Open questions

1. The first thing "Start today" shows is a "Sign in" box. Should new visitors skip it, so the page's "no account needed" holds up?
2. Should the app warn people in Safari that notes without an account can be cleared? The page does, but few will read that far.
3. Who counts as an early adopter, and what do they pay? The page promises them less than the planned $29 a year. The code has no payments, and we have no record of people who use it without an account.
4. Why did you make it? A sentence or two in your own words would help the "Who makes it?" answer.
5. Does hello@byearlybird.com receive mail? It has to before the page goes live. The app says "Contact support" but shows no address.
6. Is there a public TestFlight link? [NEEDS: link, or leave iPhone out]
7. Where will the privacy policy live? [NEEDS: link]

## Claims not proven

- **Safari clearing notes after 7 days.** This is [WebKit's stated rule](https://webkit.org/tracking-prevention/). It wasn't tested with Notebook.
- **That Railway keeps no record of requests.** The app's code doesn't log them, but the host's own logs weren't checked.
- **OpenAI's 30 days.** This comes from a comment in `server/ai/recap.ts`, not from OpenAI's current terms.
- **That sync, calendars and recaps work in the Mac app.** The code is there, but nobody has confirmed them in the released app.
- **The weaknesses of other apps.** They're general knowledge, so don't name rivals on the page without checking.
