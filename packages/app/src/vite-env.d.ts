// Build-time settings the apps' Vite builds give the shared shell, beyond Vite's own
interface ImportMetaEnv {
  /** The ai Worker's URL, when a Preview build should call a Preview of it; see ai.ts */
  readonly VITE_AI_URL?: string;
}
