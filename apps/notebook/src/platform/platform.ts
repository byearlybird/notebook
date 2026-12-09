/**
 * What the notebook needs from where it runs. The app imports one implementation as `#platform`:
 * `tauri.ts` for the iOS app, or `web.ts` for the browser, which `vp build --mode web`
 * picks (vite.config.ts), so neither build carries the other's code. TypeScript and tests get
 * `none.ts`.
 */
export type Platform = {
  /** earlybird-sync (apps/sync): where its routes are, and a `fetch` that reaches them. */
  server: { url: string; fetch: typeof fetch };
  openUrl(url: string): Promise<void>;
  /** Saves `text` as a file named `name`; false if the user cancelled. */
  saveTextFile(name: string, text: string): Promise<boolean>;
  tapFeedback(): void;
  /** Why the notebook may fail to open here, shown with the error; null where no cause is likely. */
  openFailedHint: string | null;
};
