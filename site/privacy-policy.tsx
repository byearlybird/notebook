import { Document, EMAIL, PRIVACY_PATH, TextLink } from "./document";
import type { Assets } from "./document";

// Must stay true of what's encrypted (PRIVATE_FIELDS in src/records.ts) and what a recap sends
// (server/ai/recap.ts).

export function PrivacyPolicy({ assets }: { assets: Assets }) {
  return (
    <Document
      assets={assets}
      path={PRIVACY_PATH}
      title="Notebook: privacy policy"
      description="Your notebook is yours. We don’t read it, sell it, or use it to market to you."
    >
      <div className="mx-auto max-w-2xl px-5 sm:px-8">
        <header className="py-7">
          <a
            href="/notebook"
            className="font-title text-heading font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            Notebook
          </a>
        </header>
        <main className="flex flex-col gap-5 pt-12 pb-16 text-heading font-normal text-pretty sm:pt-20">
          <h1 className="mb-3 font-title text-5xl leading-none font-medium tracking-tight">
            Privacy policy
          </h1>
          <p>
            Your notebook is yours. We don’t read it, sell it, or use it to market to you. There are
            no ads and no trackers.
          </p>
          <p>
            If you make an account, we keep your email address and your synced notebook. What you
            write is locked before it reaches us, so we couldn’t read it if we wanted to. We can see
            a few basics, like dates and what’s checked off.
          </p>
          <p>
            The one exception is Recap. It never runs unless you ask it to. When you do, we send
            that week to an AI company to write your recap. We don’t tell them who you are, but they
            do see what you wrote. We don’t keep a copy, and it isn’t used to train AI.
          </p>
          <p>Want out? Delete your account in the app, and we delete what we have.</p>
          <p>
            Questions? <TextLink href={`mailto:${EMAIL}`}>{EMAIL}</TextLink>
          </p>
          <p className="text-control text-text-muted">
            Early Bird Studio, LLC. Updated December 31, 2026.
          </p>
        </main>
      </div>
    </Document>
  );
}
