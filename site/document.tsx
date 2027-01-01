import type { ReactNode } from "react";

const SITE_URL = "https://byearlybird.com";
export const APP_URL = "https://notebook.byearlybird.com";
export const MAC_APP_URL = "https://github.com/byearlybird/notebook/releases/latest";
export const PRIVACY_PATH = "/notebook/privacy";
export const EMAIL = "hello@byearlybird.com";

export type Assets = {
  css: string;
  fonts: string[];
  icon: string;
  /** What a link to a page shows when it's shared. */
  preview: string;
};

export function Document({
  assets,
  path,
  title,
  description,
  children,
}: {
  assets: Assets;
  path: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {assets.fonts.map((href) => (
          <link key={href} rel="preload" href={href} as="font" type="font/woff2" crossOrigin="" />
        ))}
        <link rel="stylesheet" href={assets.css} />
        <title>{title}</title>
        <meta name="description" content={description} />
        <link rel="icon" href={assets.icon} />
        <link rel="canonical" href={SITE_URL + path} />
        <meta property="og:url" content={SITE_URL + path} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:image" content={SITE_URL + assets.preview} />
        <meta name="twitter:card" content="summary_large_image" />
      </head>
      <body>
        {children}
        <footer className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 px-5 py-10 text-control font-normal text-text-muted sm:px-8">
          <span>Notebook by Early Bird</span>
          <TextLink href={MAC_APP_URL}>Mac app</TextLink>
          <TextLink href={PRIVACY_PATH}>Privacy</TextLink>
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

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      className="text-accent underline underline-offset-2 hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
    >
      {children}
    </a>
  );
}
