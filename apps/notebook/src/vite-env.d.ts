// Build-time settings the client reads from import.meta.env, beyond Vite's own
interface ImportMetaEnv {
  /** The ai Worker's URL, when a Preview build should call a Preview of it; see extract/extract-client.ts */
  readonly VITE_AI_URL?: string;
}
