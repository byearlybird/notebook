import type { StorageDescriptor } from "@byearlybird/starling-client";

/**
 * What the notebook needs from where it runs. The app imports one implementation as `#platform`:
 * `tauri.ts` for the macOS and iOS apps, or `web.ts` for the browser, which `vp build --mode web`
 * picks (vite.config.ts), so neither build carries the other's code. TypeScript and tests get
 * `none.ts`.
 */
export type Platform = {
  /** Where the records are kept on this device. */
  storage: StorageDescriptor;
  /** earlybird-sync (apps/sync): where its routes are, and a `fetch` that reaches them. */
  server: { url: string; fetch: typeof fetch };
  /** Runs `flush`, saving the row being typed in, before the page goes away, as far as the platform waits. */
  onLeave(flush: () => Promise<void>): void;
  /** Opens a web address in the browser. */
  openUrl(url: string): Promise<void>;
  /** Saves `text` as a file named `name`; false if the user cancelled. */
  saveTextFile(name: string, text: string): Promise<boolean>;
  /** A light tap, on devices that have haptics. */
  tapFeedback(): void;
  /** The device's calendars (`plugins/tauri-plugin-calendar`), or null where there are none to read. */
  calendar: CalendarPlugin | null;
};

export type CalendarPlugin = {
  /** Runs one of the plugin's commands, rejecting with the plugin's error. */
  invoke(command: string, args: Record<string, unknown>): Promise<unknown>;
  /** Calls `onChange` whenever the device's calendars or events change. */
  watch(onChange: () => void): Promise<void>;
};
