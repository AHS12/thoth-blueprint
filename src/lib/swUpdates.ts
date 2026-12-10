/**
 * App updates through the service worker.
 *
 * Browsers look for a new `sw.js` when the page loads, so a tab or installed app that stays open
 * never notices a release on its own. This module keeps the registration, lets the user ask the
 * server for a new version ("Check for Updates"), checks again on its own while the app is open,
 * and remembers when a new version is ready, so a notice that arrives before the UI has mounted
 * (during the loading screen) is not lost.
 */

export const UPDATE_READY_EVENT = "sw-update-available";

const PERIODIC_CHECK_MS = 60 * 60 * 1000;
/** When the tab comes back into view, check again if the last check is older than this. */
const STALE_AFTER_MS = 15 * 60 * 1000;
const INSTALL_TIMEOUT_MS = 60 * 1000;

let registration: ServiceWorkerRegistration | null = null;
let updateReady = false;
let lastCheckAt = 0;

export type UpdateCheckResult = "update" | "none" | "offline" | "unavailable" | "error";

/** Called when a new version has been downloaded and is waiting to take over. */
export function markUpdateReady(): void {
  if (updateReady) return;
  updateReady = true;
  window.dispatchEvent(new CustomEvent(UPDATE_READY_EVENT));
}

export function isUpdateReady(): boolean {
  return updateReady;
}

function waitUntilInstalled(worker: ServiceWorker): Promise<boolean> {
  if (worker.state === "installed" || worker.state === "activated") return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(false), INSTALL_TIMEOUT_MS);
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed" || worker.state === "activated") {
        window.clearTimeout(timer);
        resolve(true);
      } else if (worker.state === "redundant") {
        window.clearTimeout(timer);
        resolve(false);
      }
    });
  });
}

/**
 * Asks the server whether a newer version exists (the browser re-downloads `sw.js`, bypassing its
 * HTTP cache) and waits for it to finish downloading when there is one.
 */
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  if (updateReady) return "update";
  if (!registration) return "unavailable";
  if (!navigator.onLine) return "offline";
  lastCheckAt = Date.now();
  try {
    await registration.update();
  } catch (error) {
    console.debug("Update check failed:", error);
    return navigator.onLine ? "error" : "offline";
  }
  if (registration.waiting) {
    markUpdateReady();
    return "update";
  }
  const installing = registration.installing;
  if (installing) {
    const installed = await waitUntilInstalled(installing);
    if (!installed) return "error";
    markUpdateReady();
    return "update";
  }
  return "none";
}

function quietCheck(): void {
  if (updateReady || !navigator.onLine || document.visibilityState !== "visible") return;
  void checkForUpdate();
}

/** Keeps the registration and starts the background checks for long-open tabs and installed apps. */
export function trackRegistration(reg: ServiceWorkerRegistration | undefined): void {
  if (!reg || registration) return;
  registration = reg;
  lastCheckAt = Date.now();
  if (reg.waiting && navigator.serviceWorker.controller) markUpdateReady();
  window.setInterval(quietCheck, PERIODIC_CHECK_MS);
  document.addEventListener("visibilitychange", () => {
    if (Date.now() - lastCheckAt > STALE_AFTER_MS) quietCheck();
  });
}
