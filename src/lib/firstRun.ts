/**
 * First-run detection: tells a brand-new visitor apart from someone who used an earlier version,
 * so new visitors are not greeted with release notes and migration prompts meant for existing users.
 *
 * Everything here is per-device UI state in localStorage (like the theme). Nothing reaches IndexedDB
 * or backups. localStorage can be unavailable (private windows, blocked storage), so every access is
 * guarded and the app behaves as for a returning user when it is.
 */

const FIRST_SEEN_AT_KEY = "onboarding.firstSeenAt";
const COHORT_KEY = "onboarding.cohort";
const WHATS_NEW_SEEN_KEY = "whatsNewSeenVersion";
const LEGACY_HISTORY_KEYS = [
  WHATS_NEW_SEEN_KEY,
  "guidedExperienceOpened.gallery",
  "guidedExperienceOpened.editor",
  "onboardingCompleted",
  "checkpointMigrationAcknowledgedVersion",
  "checkpointMigrationPreference",
];
export const CHECKPOINT_MIGRATION_ACK_VERSION_KEY = "checkpointMigrationAcknowledgedVersion";
export const CHECKPOINT_MIGRATION_PREFERENCE_KEY = "checkpointMigrationPreference";

export type UserCohort = "new" | "returning";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the app still works, it just can't remember this.
  }
}

export function currentAppVersion(): string {
  return typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.0.0";
}

let cohortThisSession: UserCohort | null = null;
let firstSessionThisLoad = false;

/**
 * Runs once after the diagrams are loaded. The first time it runs on a device it records whether the
 * visitor is new (no diagrams and no trace of an earlier version) and, for a new visitor, marks the
 * current release notes as seen and the checkpoint migration as done, since there is nothing to migrate.
 */
export function initFirstRun(diagramCount: number): UserCohort {
  if (cohortThisSession) return cohortThisSession;
  const stored = read(COHORT_KEY);
  if (stored === "new" || stored === "returning") {
    cohortThisSession = stored;
    return stored;
  }

  const hasHistory = diagramCount > 0 || LEGACY_HISTORY_KEYS.some((key) => read(key) !== null);
  const cohort: UserCohort = hasHistory ? "returning" : "new";
  write(COHORT_KEY, cohort);
  write(FIRST_SEEN_AT_KEY, new Date().toISOString());
  if (cohort === "new") {
    const version = currentAppVersion();
    write(WHATS_NEW_SEEN_KEY, version);
    write(CHECKPOINT_MIGRATION_PREFERENCE_KEY, "enabled");
    write(CHECKPOINT_MIGRATION_ACK_VERSION_KEY, version);
  }
  cohortThisSession = cohort;
  firstSessionThisLoad = true;
  return cohort;
}

/** The cohort recorded by {@link initFirstRun}; "returning" before it has run. */
export function userCohort(): UserCohort {
  return cohortThisSession ?? (read(COHORT_KEY) === "new" ? "new" : "returning");
}

/** True during the very first session on this device (the load in which the cohort was recorded). */
export function isFirstSession(): boolean {
  return firstSessionThisLoad;
}

/** When this device first opened the app, if known. */
export function firstSeenAt(): Date | null {
  const value = read(FIRST_SEEN_AT_KEY);
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** One-time flags for hints and prompts ("seen once, never again"). */
export function hasSeen(id: string): boolean {
  return read(`seen.${id}`) === "1";
}

export function markSeen(id: string): void {
  write(`seen.${id}`, "1");
}

export const storage = { read, write };
