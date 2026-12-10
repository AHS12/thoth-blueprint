import { currentAppVersion, hasSeen, markSeen, storage, userCohort } from "@/lib/firstRun";
import { create } from "zustand";
import { parseFeed, type Announcement } from "./schema";
import { activeAnnouncements, type AnnouncementPlatform, type LocalizedAnnouncement } from "./select";

/**
 * Loads the announcements feed after start-up, keeps the last good copy for offline use, and
 * remembers dismissals. A dismissal is a permanent per-announcement flag (`seen.announcement.<id>`,
 * the same one-time pattern as the hints and the tour offer): it is never pruned or reset, so a
 * crossed-out announcement stays hidden after feed refreshes, app updates, or if it is edited,
 * withdrawn and published again under the same id. The request carries nothing about the user: no cookies, no query string.
 * `VITE_ANNOUNCEMENTS_URL` overrides the feed URL; set it to an empty string to turn the feature off.
 */
const FEED_URL: string = import.meta.env.VITE_ANNOUNCEMENTS_URL ?? "/announcements.json";
const CACHE_KEY = "announcements.cache";
const REFRESH_AFTER_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4000;

interface CachedFeed {
  fetchedAt: number;
  raw: unknown;
}

function readCache(): CachedFeed | null {
  try {
    const value = storage.read(CACHE_KEY);
    return value ? (JSON.parse(value) as CachedFeed) : null;
  } catch {
    return null;
  }
}

const dismissedFlag = (id: string) => `announcement.${id}`;

/** The ids in `feed` this device has dismissed. */
function dismissedIn(feed: readonly Announcement[]): Set<string> {
  return new Set(feed.filter((item) => hasSeen(dismissedFlag(item.id))).map((item) => item.id));
}

export function currentPlatform(): AnnouncementPlatform {
  if (typeof __PLATFORM__ !== "undefined" && __PLATFORM__ === "desktop") return "desktop";
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
  return standalone ? "pwa" : "web";
}

interface AnnouncementsState {
  feed: Announcement[];
  dismissed: Set<string>;
  fetchedAt: number;
  load: () => Promise<void>;
  dismiss: (id: string) => void;
}

const cached = readCache();
const cachedFeed = cached ? parseFeed(cached.raw) : [];

export const useAnnouncementsStore = create<AnnouncementsState>((set, get) => ({
  feed: cachedFeed,
  dismissed: dismissedIn(cachedFeed),
  fetchedAt: cached?.fetchedAt ?? 0,
  load: async () => {
    if (!FEED_URL) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(FEED_URL, { cache: "no-cache", credentials: "omit", signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const raw: unknown = await response.json();
      const fetchedAt = Date.now();
      storage.write(CACHE_KEY, JSON.stringify({ fetchedAt, raw } satisfies CachedFeed));
      const feed = parseFeed(raw);
      set({ feed, dismissed: dismissedIn(feed), fetchedAt });
    } catch (error) {
      console.debug("Announcements not updated:", error instanceof Error ? error.message : error);
    } finally {
      window.clearTimeout(timer);
    }
  },
  dismiss: (id) => {
    const item = get().feed.find((entry) => entry.id === id);
    if (item && !item.dismissible) return;
    markSeen(dismissedFlag(id));
    set({ dismissed: new Set(get().dismissed).add(id) });
  },
}));

let started = false;

/** Starts loading after the app is idle, and refreshes when the tab comes back after a while. */
export function startAnnouncements(): void {
  if (started || !FEED_URL) return;
  started = true;
  const load = () => void useAnnouncementsStore.getState().load();
  if ("requestIdleCallback" in window) window.requestIdleCallback(load, { timeout: 5000 });
  else setTimeout(load, 2000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() - useAnnouncementsStore.getState().fetchedAt > REFRESH_AFTER_MS) load();
  });
}

/** The announcements that apply to this user now, in their language. */
export function useActiveAnnouncements(language = "en"): LocalizedAnnouncement[] {
  const feed = useAnnouncementsStore((state) => state.feed);
  const dismissed = useAnnouncementsStore((state) => state.dismissed);
  return activeAnnouncements(feed, {
    now: new Date(),
    platform: currentPlatform(),
    appVersion: currentAppVersion(),
    cohort: userCohort(),
    language,
    dismissed,
  });
}

/** True when there's an active announcement the user hasn't dismissed (for the Help menu dot). */
export function useHasUnreadAnnouncements(): boolean {
  return useActiveAnnouncements().some((item) => !item.dismissed);
}
