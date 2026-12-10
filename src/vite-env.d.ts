/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare const __APP_VERSION__: string;
declare const __GIT_HASH__: string;
/** "web" for the website and PWA; a desktop build sets "desktop" (THOTH_PLATFORM at build time). */
declare const __PLATFORM__: "web" | "desktop";

interface ImportMetaEnv {
  /** Announcements feed URL; empty turns announcements off. Defaults to /announcements.json. */
  readonly VITE_ANNOUNCEMENTS_URL?: string;
}

interface Window {
  updateSW: (reloadPage?: boolean) => Promise<void>;
}

interface Navigator {
  standalone?: boolean;
}