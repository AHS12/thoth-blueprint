/**
 * Cooperative pauses for the long-running importers.
 *
 * The importers used to `await setTimeout(0)` after every table. Browsers clamp that to about 4 ms in
 * a visible tab and throttle it to about a second (or less often) in a hidden one, so a 5,000-table
 * import spent ~20 s waiting in the foreground and over an hour in a background tab.
 *
 * A yielder instead pauses only after ~12 ms of work, pauses through a MessageChannel (not throttled
 * in hidden tabs), skips pausing entirely while the tab is hidden (nobody is watching the progress
 * bar), and checks an AbortSignal at each step so an import can be cancelled.
 */

const WORK_SLICE_MS = 12;

let channel: MessageChannel | null = null;
const waiting: (() => void)[] = [];

function nextTask(): Promise<void> {
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => waiting.shift()?.();
  }
  return new Promise((resolve) => {
    waiting.push(resolve);
    channel!.port2.postMessage(0);
  });
}

/** The error an importer throws when its import was cancelled. */
export class ImportCancelledError extends Error {
  constructor() {
    super("Import cancelled.");
    this.name = "ImportCancelledError";
  }
}

export function isImportCancelled(error: unknown): boolean {
  return error instanceof ImportCancelledError || (error instanceof DOMException && error.name === "AbortError");
}

/** Throws {@link ImportCancelledError} if the signal was aborted. */
export function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ImportCancelledError();
}

/**
 * Returns a function to call once per unit of work (a table, a statement). It returns at once most of
 * the time, lets the browser paint and handle input every ~12 ms, and throws if the import was cancelled.
 */
export function createYielder(signal?: AbortSignal): () => Promise<void> {
  let sliceStart = performance.now();
  return async () => {
    throwIfCancelled(signal);
    if (typeof document !== "undefined" && document.hidden) return;
    if (performance.now() - sliceStart < WORK_SLICE_MS) return;
    await nextTask();
    sliceStart = performance.now();
    throwIfCancelled(signal);
  };
}
