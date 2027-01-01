import { ButtonLink } from "@byearlybird/ui";
import { cx } from "class-variance-authority";
import {
  CalendarDaysIcon,
  DownloadIcon,
  LaptopIcon,
  NotebookTabsIcon,
  PlusIcon,
  SparklesIcon,
  SquareIcon,
  WifiOffIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

// The facts behind this copy, and what isn't proven yet, are in docs/marketing-copy.md.

const SITE_URL = "https://byearlybird.com";
const APP_URL = "https://notebook.byearlybird.com";
const MAC_APP_URL = "https://github.com/byearlybird/notebook/releases/latest";
const EMAIL = "hello@byearlybird.com";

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
  phone: CloseUp;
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
        <main>
          <Hero phone={assets.phone} />
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <Problem />
            <Features closeUps={assets.closeUps} />
            <More />
            <Steps />
            <Privacy />
            <Questions />
            <Close />
          </div>
        </main>
        <footer className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 px-5 py-10 text-control font-normal text-text-muted sm:px-8">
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
      </body>
    </html>
  );
}

/** An early bird's sunrise, with today's page coming up over the hills. */
function Hero({ phone }: { phone: CloseUp }) {
  return (
    <div className="relative isolate m-2 overflow-hidden rounded-4xl bg-info-border sm:m-4">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <header className="flex items-center gap-2 py-5">
          <span className="font-title text-heading font-medium">Notebook</span>
          <span className="text-control font-normal max-sm:hidden">by Early Bird</span>
          <ButtonLink href={APP_URL} className="ml-auto">
            Start today
          </ButtonLink>
        </header>
        <div className="grid gap-x-8 lg:grid-cols-2">
          <div className="relative z-20 pt-12 sm:pt-20 lg:pb-56">
            <h1 className="font-title text-5xl leading-none font-medium tracking-tight text-balance sm:text-7xl lg:text-6xl xl:text-7xl">
              Keep quitting notes apps?
            </h1>
            <p className="mt-6 font-title text-2xl leading-snug text-balance sm:text-3xl">
              Write it down. That’s the whole job.
            </p>
            <p className="mt-4 max-w-md text-heading font-normal text-pretty lg:max-w-sm xl:max-w-md">
              Notebook gives you a fresh page every day for notes and tasks. You write. It remembers
              where things are.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
              <StartButton />
              <p className="text-control font-normal">
                No account needed. Or <TextLink href={MAC_APP_URL}>get the Mac app</TextLink>.
              </p>
            </div>
          </div>
          <div className="relative mx-auto mt-16 -mb-28 w-72 sm:w-80 lg:mt-12 lg:-mb-16 lg:self-end xl:self-start">
            <div className="absolute -top-6 -left-20 -z-10 size-72 animate-sunrise rounded-full bg-accent-fill motion-reduce:animate-none sm:-left-32 sm:size-96" />
            <div className="overflow-hidden rounded-4xl border-8 border-on-accent bg-bg pt-5 shadow-lifted">
              <Picture
                image={phone}
                width={1080}
                height={2040}
                alt="Today’s page in Notebook on a phone, with a few notes and to-dos."
              />
            </div>
            <Jotting className="top-24 -right-40 rotate-3">Buy birthday candles</Jotting>
            <Jotting className="top-80 -left-44 -rotate-3">Ask about the blue paint</Jotting>
            <Jotting className="top-108 -right-40 -rotate-2">Return the library books</Jotting>
          </div>
        </div>
      </div>
      <svg
        viewBox="0 0 1200 200"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-x-0 -bottom-px z-10 h-28 w-full text-success-border sm:h-44"
      >
        <path
          d="M0 90C180 10 380 20 600 90S1000 150 1200 50V200H0Z"
          fill="currentColor"
          className="brightness-90"
        />
        <path d="M0 150C220 90 420 190 700 130S1080 90 1200 140V200H0Z" fill="currentColor" />
      </svg>
    </div>
  );
}

/** A passing thought on its way to the page. There's only room for them on a wide screen. */
function Jotting({ className, children }: { className: string; children: ReactNode }) {
  return (
    <p
      aria-hidden="true"
      className={cx(
        "absolute flex items-center gap-2 rounded-content bg-surface px-4 py-3 text-control whitespace-nowrap shadow-float max-xl:hidden",
        className,
      )}
    >
      <SquareIcon className="size-4 text-text-muted" />
      {children}
    </p>
  );
}

function Problem() {
  return (
    <section className="mx-auto mt-24 max-w-2xl text-center sm:mt-36">
      <h2 className="font-title text-4xl leading-tight font-medium tracking-tight text-balance sm:text-5xl">
        You’ve been here before.
      </h2>
      <p className="mt-6 text-heading font-normal text-pretty">
        You made the folders. You picked the tags. There may have been a color system.
      </p>
      <p className="mt-4 text-heading font-normal text-pretty">
        Then you got busy and missed a week. Opening the app felt like being behind, so you stopped
        opening it.
      </p>
    </section>
  );
}

function Features({ closeUps }: { closeUps: Assets["closeUps"] }) {
  return (
    <div className="mt-24 flex flex-col gap-5 sm:mt-36 sm:gap-8">
      <Feature
        name="Today"
        title="Every thought already has a place."
        closeUp={closeUps.today}
        alt="Today’s page, with a few notes and to-dos written one after another."
        className="bg-accent-fill/30"
      >
        Notebook opens to today. Dinner plans, a work thing, what the vet said: it all goes on the
        same page, saved under the day you wrote it.
      </Feature>
      <Feature
        name="Review"
        title="Catch up on old tasks, one at a time."
        closeUp={closeUps.review}
        alt="Review, showing one old to-do with buttons to move it, complete it or delete it."
        className="bg-accent-border"
      >
        Review shows you each one you didn’t get to. Do it, move it, skip it or delete it. Deleting
        counts as progress.
      </Feature>
      <Feature
        name="Search"
        title="Find it later without filing it now."
        closeUp={closeUps.search}
        alt="A search for “soup”, finding five notes and tasks from September to today."
        className="bg-info-border"
      >
        You had great soup somewhere in October. Type “soup” in Search to see every note and task
        that mentions it, and the day you wrote each one.
      </Feature>
      <Feature
        name="Habits"
        title="Skip a week. Nothing nags you."
        closeUp={closeUps.habits}
        alt="Habits for December, with a week skipped and then picked up again."
        className="bg-success-border"
      >
        You won’t get reminders, and there’s no streak to break. Go on vacation. Today’s page will
        be ready when you’re back.
      </Feature>
    </div>
  );
}

function Feature({
  name,
  title,
  closeUp,
  alt,
  className,
  children,
}: {
  name: string;
  title: string;
  closeUp: CloseUp;
  alt: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cx(
        "group grid items-center gap-x-16 gap-y-10 rounded-4xl p-6 sm:p-10 lg:grid-cols-2 lg:p-16",
        className,
      )}
    >
      <div>
        <p className="text-subhead">{name}</p>
        <h2 className="mt-3 font-title text-3xl leading-tight font-medium tracking-tight text-balance sm:text-4xl">
          {title}
        </h2>
        <p className="mt-4 text-heading font-normal text-pretty">{children}</p>
      </div>
      <div className="overflow-hidden rounded-3xl shadow-lifted lg:rounded-4xl lg:group-even:order-first">
        <Picture image={closeUp} width={1080} height={1056} alt={alt} />
      </div>
    </section>
  );
}

type PictureProps = { image: CloseUp; width: number; height: number; alt: string };

function Picture({ image, width, height, alt }: PictureProps) {
  return (
    <picture>
      <source media="(prefers-color-scheme: dark)" srcSet={image.dark} />
      <img src={image.light} width={width} height={height} alt={alt} className="h-auto w-full" />
    </picture>
  );
}

function More() {
  return (
    <section className="mt-24 sm:mt-36">
      <h2 className="text-center font-title text-4xl leading-tight font-medium tracking-tight text-balance sm:text-5xl">
        There’s more, if you want it.
      </h2>
      <ul className="mt-14 grid gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
        <Extra icon={SparklesIcon} title="Recap">
          Tap it for a short look back at your week.
        </Extra>
        <Extra icon={CalendarDaysIcon} title="Calendar">
          See your calendar next to your notes.
        </Extra>
        <Extra icon={NotebookTabsIcon} title="Notebooks">
          Keep work and home apart, if that helps.
        </Extra>
        <Extra icon={WifiOffIcon} title="Works offline">
          Write on a plane, in a basement or at the cabin.
        </Extra>
        <Extra icon={DownloadIcon} title="Yours to keep">
          Save everything you wrote as Markdown, a plain text file.
        </Extra>
        <Extra icon={LaptopIcon} title="Phone and computer">
          Use it in your browser, or get the Mac app.
        </Extra>
      </ul>
    </section>
  );
}

function Extra({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <li>
      <Icon aria-hidden="true" className="size-7 text-accent" strokeWidth={1.5} />
      <h3 className="mt-4 text-heading">{title}</h3>
      <p className="mt-1 text-text-muted">{children}</p>
    </li>
  );
}

function Steps() {
  return (
    <section className="mt-24 sm:mt-36">
      <h2 className="text-center font-title text-4xl leading-tight font-medium tracking-tight text-balance sm:text-5xl">
        How to use a notebook
      </h2>
      <ol className="mt-14 grid gap-x-10 gap-y-10 sm:grid-cols-3">
        <Step number={1} title="Open today’s page">
          Tap Start today, then “Not now” if it asks you to sign in.
        </Step>
        <Step number={2} title="Write something">
          Anything. “Buy milk” counts.
        </Step>
        <Step number={3} title="Close it">
          It’s saved. Go do something else.
        </Step>
      </ol>
      <div className="mt-12 text-center">
        <StartButton />
      </div>
    </section>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <li className="flex flex-col items-center text-center">
      <span
        aria-hidden="true"
        className="flex size-14 items-center justify-center rounded-full bg-accent-fill font-title text-2xl font-medium text-on-accent"
      >
        {number}
      </span>
      <h3 className="mt-5 text-heading">{title}</h3>
      <p className="mt-1 text-text-muted">{children}</p>
    </li>
  );
}

function Privacy() {
  return (
    <Section title="We can’t read the notes you sync.">
      <p className="max-w-prose text-heading font-normal">
        When you make an account, your notes are locked before they reach us. We can’t open them,
        even if we’re curious.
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
      <div className="divide-y divide-border border-y border-border">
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
            It’s free right now. Someday we plan to charge about $29 a year, but we won’t ask for
            money until we’re confident it’s worth it.
          </p>
          <p>
            If you’re here before then, you’ll get a lower price. We’re called Early Bird, so it
            seemed only fair.
          </p>
        </Question>
        <Question title="What if I forget my password?">
          <p>
            You’ll get a recovery code when you sign up. Keep it somewhere safe. If you forget your
            password, you’ll need that code to open your notes, and we can’t look it up for you.
          </p>
        </Question>
        <Question title="Who makes it?">
          <p>Early Bird Studio, LLC. Or rather, me. I’m Nick Murphy.</p>
          <p>
            Found a problem, or have an idea? Write to me at{" "}
            <TextLink href={`mailto:${EMAIL}`}>{EMAIL}</TextLink>.
          </p>
        </Question>
      </div>
    </Section>
  );
}

function Question({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring [&::-webkit-details-marker]:hidden">
        {title}
        <PlusIcon
          aria-hidden="true"
          className="size-5 shrink-0 text-text-muted transition-transform group-open:rotate-45 motion-reduce:transition-none"
        />
      </summary>
      <div className="flex max-w-prose flex-col gap-3 pb-6 text-text-muted">{children}</div>
    </details>
  );
}

function Close() {
  return (
    <section className="mt-24 rounded-4xl bg-accent-fill px-6 py-16 text-center text-on-accent scheme-light sm:mt-36 sm:px-12 sm:py-24">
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
