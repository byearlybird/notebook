import { ButtonLink } from "@byearlybird/ui";
import { cx } from "class-variance-authority";
import type { ReactNode } from "react";

// The facts behind this copy, and what isn't proven yet, are in docs/marketing-copy.md.

const SITE_URL = "https://byearlybird.com";
const APP_URL = "https://notebook.byearlybird.com";
const MAC_APP_URL = "https://github.com/byearlybird/notebook/releases/latest";

const TITLE = "Notebook: write it down. That’s the whole job.";
const DESCRIPTION =
  "A fresh page every day for notes and tasks. Write something down, and you can search for it later.";

type CloseUp = { light: string; dark: string };

export type Assets = {
  css: string;
  fonts: string[];
  icon: string;
  /** What a link to the page shows when it's shared. */
  preview: string;
  closeUps: Record<"today" | "review" | "search" | "habits", CloseUp>;
};

export function LandingPage({ assets }: { assets: Assets }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {assets.fonts.map((href) => (
          <link key={href} rel="preload" href={href} as="font" type="font/woff2" crossOrigin="" />
        ))}
        <link rel="stylesheet" href={assets.css} />
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <link rel="icon" href={assets.icon} />
        <link rel="canonical" href={`${SITE_URL}/notebook`} />
        <meta property="og:url" content={`${SITE_URL}/notebook`} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={TITLE} />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:image" content={SITE_URL + assets.preview} />
        <meta name="twitter:card" content="summary_large_image" />
      </head>
      <body>
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <header className="flex items-baseline gap-2 py-6">
            <span className="font-title text-heading font-medium">Notebook</span>
            <span className="text-control font-normal text-text-muted">by Early Bird</span>
          </header>
          <main>
            <Hero />
            <Problem />
            <Benefits closeUps={assets.closeUps} />
            <Privacy />
            <Questions />
            <Close />
          </main>
          <footer className="flex flex-wrap gap-x-6 gap-y-2 py-10 text-control font-normal text-text-muted">
            <span>Notebook by Early Bird</span>
            <TextLink href={MAC_APP_URL}>Mac app</TextLink>
            <span className="sm:ml-auto">
              Made with{" "}
              <span role="img" aria-label="coffee">
                ☕️
              </span>{" "}
              in Chicago, IL
            </span>
          </footer>
        </div>
      </body>
    </html>
  );
}

function Hero() {
  return (
    <section className="pt-12 sm:pt-20">
      <p className="text-subhead font-normal text-balance text-text-muted">
        A daily notebook for people who quit notes apps
      </p>
      <h1 className="mt-4 max-w-3xl font-title text-5xl leading-none font-medium tracking-tight text-balance sm:text-7xl">
        Write it down. That’s the whole job.
      </h1>
      <p className="mt-6 max-w-xl text-heading font-normal text-text-muted text-balance">
        Notebook gives you a fresh page every day for notes and tasks. Write something down, and you
        can search for it later.
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
        <StartButton />
        <p className="text-control font-normal text-text-muted">
          No account needed. Or <TextLink href={MAC_APP_URL}>get the Mac app</TextLink>.
        </p>
      </div>
    </section>
  );
}

function Problem() {
  return (
    <Section title="You’ve been here before.">
      <div className="flex max-w-prose flex-col gap-4 text-heading font-normal">
        <p>
          You made the folders. You picked the tags. You copied the same to-dos from one list to the
          next.
        </p>
        <p>
          Then you got busy and missed a week. Opening the app felt like being behind, so you
          stopped opening it.
        </p>
      </div>
    </Section>
  );
}

function Benefits({ closeUps }: { closeUps: Assets["closeUps"] }) {
  return (
    <section className="mt-24 sm:mt-36">
      <h2 className="font-title text-4xl leading-tight font-medium tracking-tight text-balance">
        Less to look after
      </h2>
      <ul className="mt-10 grid gap-x-8 gap-y-14 sm:grid-cols-2">
        <Benefit
          title="Every thought already has a place."
          closeUp={closeUps.today}
          alt="Today’s page, with a few notes and to-dos written one after another."
          panelClassName="bg-accent-fill/30"
        >
          Notebook opens to today. Write a line and it’s saved under that day, so you don’t have to
          pick a folder.
        </Benefit>
        <Benefit
          title="Catch up on old tasks, one at a time."
          closeUp={closeUps.review}
          alt="Review, showing one old to-do with buttons to move it, complete it or delete it."
          panelClassName="bg-accent-border"
        >
          Review shows you each one you didn’t get to. Do it, move it, delete it or skip it. The
          rest stay together in Tasks, so you don’t have to hunt for them.
        </Benefit>
        <Benefit
          title="Find it later without filing it now."
          closeUp={closeUps.search}
          alt="A search for “soup”, finding five notes and tasks from September to today."
          panelClassName="bg-info-border"
        >
          You don’t need to remember where you put something. Type a word in Search to see the notes
          and tasks that have it, and the day each one is from.
        </Benefit>
        <Benefit
          title="Skip a week. Nothing nags you."
          closeUp={closeUps.habits}
          alt="Habits for December, with a week skipped and then picked up again."
          panelClassName="bg-success-border"
        >
          You won’t get reminders, and there’s no streak to break. Come back when you like, and
          today’s page is ready.
        </Benefit>
      </ul>
      <p className="mt-14 max-w-prose text-text-muted">
        Want more? Add habits, see your calendar, or tap Recap for a short look back at your week.
      </p>
    </section>
  );
}

function Benefit({
  title,
  closeUp,
  alt,
  panelClassName,
  children,
}: {
  title: string;
  closeUp: CloseUp;
  alt: string;
  panelClassName: string;
  children: ReactNode;
}) {
  return (
    <li>
      <div className={cx("rounded-overlay p-5 lg:p-10", panelClassName)}>
        <picture>
          <source media="(prefers-color-scheme: dark)" srcSet={closeUp.dark} />
          <img
            src={closeUp.light}
            width={1080}
            height={1056}
            alt={alt}
            className="h-auto w-full rounded-3xl shadow-float lg:rounded-4xl"
          />
        </picture>
      </div>
      <h3 className="mt-5 text-heading text-balance">{title}</h3>
      <p className="mt-2 text-text-muted">{children}</p>
    </li>
  );
}

function Privacy() {
  return (
    <Section title="We can’t read the notes you sync.">
      <p className="max-w-prose text-heading font-normal">
        When you make an account, your notes are locked before they reach us. We can’t open them.
      </p>
      <p className="mt-4 max-w-prose text-text-muted">
        The one exception is Recap. When you tap it, an AI service reads that week’s notes, tasks
        and habits to write your recap. It never runs by itself.
      </p>
      <p className="mt-4 max-w-prose text-text-muted">
        Read the privacy policy <Needs>link</Needs>.
      </p>
    </Section>
  );
}

function Questions() {
  return (
    <Section title="Questions">
      <div className="flex max-w-prose flex-col gap-8">
        <Question title="Do I have to sign up?">
          <p>
            No. Tap “Not now” and start writing. Your notes stay in that one browser or app. Make an
            account when you want them on your other devices.
          </p>
          <p>
            If you use Safari, make an account soon. Safari can clear your notes if you don’t visit
            for seven days. With an account, you can sign in and get them back.
          </p>
        </Question>
        <Question title="Does it work offline?">
          <p>
            Yes. Once you’ve opened it, you can write, check off tasks and search with no internet.
            If you have an account, your other devices catch up when you’re back online. Recap and
            calendar updates need internet.
          </p>
        </Question>
        <Question title="What can I use it on?">
          <p>
            Any computer or phone with an up-to-date browser. There’s also a{" "}
            <TextLink href={MAC_APP_URL}>Mac app</TextLink>, for up-to-date Macs with an M1 chip or
            newer.
          </p>
        </Question>
        <Question title="Can I take my notes with me?">
          <p>
            Yes. You can save your notes, tasks and habits as Markdown, a plain text file, any time.
          </p>
        </Question>
        <Question title="What does it cost?">
          <p>
            <Needs>price, and whether it will change</Needs>
          </p>
        </Question>
        <Question title="What if I forget my password?">
          <p>
            You’ll get a recovery code when you sign up. Keep it somewhere safe. If you forget your
            password, you’ll need that code to open your notes, and we can’t look it up for you.
          </p>
        </Question>
        <Question title="Who makes it?">
          <p>
            Early Bird. <Needs>who that is, and why you made it</Needs>
          </p>
          <p>
            Write to us at <Needs>support email</Needs>.
          </p>
        </Question>
      </div>
    </Section>
  );
}

function Question({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-heading">{title}</h3>
      <div className="mt-2 flex flex-col gap-3 text-text-muted">{children}</div>
    </div>
  );
}

function Close() {
  return (
    <section className="mt-24 rounded-overlay bg-accent-fill px-6 py-14 text-on-accent scheme-light sm:mt-36 sm:px-12 sm:py-20">
      <h2 className="font-title text-4xl leading-none font-medium tracking-tight text-balance sm:text-6xl">
        Today’s page is ready.
      </h2>
      <p className="mt-5 text-heading font-normal">
        Start with one line. You don’t need an account.
      </p>
      <div className="mt-8">
        <StartButton />
      </div>
    </section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-24 grid gap-x-12 gap-y-8 sm:mt-36 lg:grid-cols-3">
      <h2 className="font-title text-4xl leading-tight font-medium tracking-tight text-balance">
        {title}
      </h2>
      <div className="lg:col-span-2">{children}</div>
    </section>
  );
}

/** Bigger than any of the library's sizes, so it takes none of them. */
function StartButton() {
  return (
    <ButtonLink href={APP_URL} size={null} className="h-14 px-8 text-heading">
      Start today
    </ButtonLink>
  );
}

function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      className="text-accent underline underline-offset-2 hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
    >
      {children}
    </a>
  );
}

/** Copy still to be written. None may be left when the page goes live. */
function Needs({ children }: { children: ReactNode }) {
  return <mark className="bg-accent-fill px-1 text-on-accent">[NEEDS: {children}]</mark>;
}
