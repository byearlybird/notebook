import { isTauri } from "@tauri-apps/api/core";
import { tauriPlatform } from "./tauri";
import { webPlatform } from "./web";

/** What the notebook needs from where it runs. */
export type Platform = {
  /** The notebook's own (server/index.ts): where its `/api/` is, and a `fetch` that reaches it. */
  server: { url: string; fetch: typeof fetch };
  openURL: (url: string) => void;
  /** Resolves once the user has saved the file or cancelled, where that can be known. */
  saveTextFile: (file: TextFile) => Promise<void>;
  tapFeedback: () => void;
  /** Keeps the page's files offline and offers new versions, where the page does that itself. */
  startUpdates: () => void;
};

export type TextFile = {
  readonly name: string;
  readonly text: string;
  readonly type: "application/json" | "text/markdown";
};

export const platform: Platform = isTauri() ? tauriPlatform : webPlatform;
