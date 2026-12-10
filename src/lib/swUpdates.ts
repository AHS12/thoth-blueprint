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
/** How long to wait for the server to answer whether there is a new `sw.js`. */
const CHECK_TIMEOUT_MS = 30 * 1000;
/** If switching to the new version gives no signal, reload anyway after this long. */
const APPLY_FALLBACK_MS = 10 * 1000;

let registration: ServiceWorkerRegistration | null = null;
let updateReady = false;
let lastCheckAt = 0;
let applying = false;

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

/**
 * Resolves once the worker has finished downloading (true) or was dropped (false). There is no time
 * limit: the whole app is precached, so on a slow connection this can take minutes, and saying
 * "couldn't check" while it is still downloading would be wrong.
 */
function waitUntilInstalled(worker: ServiceWorker): Promise<boolean> {
  if (worker.state === "installed" || worker.state === "activating" || worker.state === "activated") {
    return Promise.resolve(true);
  }
  if (worker.state === "redundant") return Promise.resolve(false);
  return new Promise((resolve) => {
    const onStateChange = () => {
      if (worker.state === "installed" || worker.state === "activating" || worker.state === "activated") {
        worker.removeEventListener("statechange", onStateChange);
        resolve(true);
      } else if (worker.state === "redundant") {
        worker.removeEventListener("statechange", onStateChange);
        resolve(false);
      }
    };
    worker.addEventListener("statechange", onStateChange);
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        window.clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/**
 * Asks the server whether a newer version exists (the browser re-downloads `sw.js`, bypassing its
 * HTTP cache) and waits for it to finish downloading when there is one. `onDownloading` is called
 * when a new version was found and is still downloading.
 */
export async function checkForUpdate(onDownloading?: () => void): Promise<UpdateCheckResult> {
  if (updateReady) return "update";
  if (!registration) return "unavailable";
  if (!navigator.onLine) return "offline";
  lastCheckAt = Date.now();
  try {
    // A stalled request would otherwise leave "Checking for updates" spinning forever.
    await withTimeout(registration.update(), CHECK_TIMEOUT_MS);
  } catch (error) {
    console.debug("Update check failed:", error);
    // A download that started before the timeout still counts.
    if (!registration.installing && !registration.waiting) return navigator.onLine ? "error" : "offline";
  }
  if (registration.waiting) {
    markUpdateReady();
    return "update";
  }
  const installing = registration.installing;
  if (installing) {
    onDownloading?.();
    const installed = await waitUntilInstalled(installing);
    if (!installed) return "error";
    markUpdateReady();
    return "update";
  }
  return "none";
}

/**
 * Switches to the downloaded version and reloads the page. The new service worker is told to take
 * over, and the page reloads as soon as it has; this does not depend on the page having been
 * controlled by a service worker (a first visit or a hard reload is not), nor on workbox-window
 * having seen the update. Safe to call more than once.
 */
export function applyUpdate(): void {
  if (applying) return;
  applying = true;
  let reloaded = false;
  const reload = () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  };
  const waiting = registration?.waiting;
  if (!waiting) {
    // Nothing is waiting: either there is no service worker, or the new version already took
    // over (from another tab). A reload loads whatever is current.
    reload();
    return;
  }
  navigator.serviceWorker.addEventListener("controllerchange", reload, { once: true });
  waiting.addEventListener("statechange", () => {
    if (waiting.state === "activated") reload();
  });
  waiting.postMessage({ type: "SKIP_WAITING" });
  window.setTimeout(reload, APPLY_FALLBACK_MS);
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
  // A worker waiting next to an active one is a new version, whether or not this page is
  // controlled (a hard reload bypasses the service worker).
  if (reg.waiting && reg.active) markUpdateReady();
  // workbox-window stops listening after the first update it sees, so a second release while the
  // app stays open would otherwise go unnoticed until the next check.
  reg.addEventListener("updatefound", () => {
    const worker = reg.installing;
    if (!worker || !reg.active) return; // the first install, not an update
    void waitUntilInstalled(worker).then((installed) => {
      if (installed && reg.waiting === worker) markUpdateReady();
    });
  });
  window.setInterval(quietCheck, PERIODIC_CHECK_MS);
  document.addEventListener("visibilitychange", () => {
    if (Date.now() - lastCheckAt > STALE_AFTER_MS) quietCheck();
  });
}
