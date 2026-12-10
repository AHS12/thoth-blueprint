/**
 * Diagrams live in IndexedDB, which a browser may clear under storage pressure unless the site has
 * "persistent" storage. Browsers decide on their own (installed or often-used sites usually get it),
 * so asking never shows a prompt in Chromium and is safe to do once there is something worth keeping.
 */
export type StoragePersistence = "persistent" | "best-effort" | "unknown";

export async function storagePersistence(): Promise<StoragePersistence> {
  try {
    if (!navigator.storage?.persisted) return "unknown";
    return (await navigator.storage.persisted()) ? "persistent" : "best-effort";
  } catch {
    return "unknown";
  }
}

/** Asks the browser to keep this site's data. Returns whether storage is now persistent. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
