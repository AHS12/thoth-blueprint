import { type Diagram } from "@/lib/types";
import { runCodegen, type CodegenResult } from "./core/run";
import { type CodegenProgress, type CodegenRunOptions, type CodegenTarget } from "./core/target";
import { type CodegenWorkerRequest, type CodegenWorkerResponse } from "./worker-types";

export interface CodegenJob {
  promise: Promise<CodegenResult>;
  /** Stops the job; its promise never settles afterwards. */
  cancel: () => void;
}

let worker: Worker | null = null;
let busyId: number | null = null;
let nextId = 1;

function createWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  try {
    return new Worker(new URL("../../workers/codegen.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }
}

/**
 * Generates code in a Web Worker. A job that is still running when a new one starts is
 * cancelled by restarting the worker, so changing options never waits for a stale run.
 * Falls back to the main thread when workers are unavailable.
 */
export function startCodegen(
  target: CodegenTarget,
  diagram: Diagram,
  options: CodegenRunOptions,
  onProgress: CodegenProgress
): CodegenJob {
  if (busyId !== null && worker) {
    worker.terminate();
    worker = null;
  }
  worker ??= createWorker();
  const current = worker;
  if (!current) {
    let cancelled = false;
    const promise = new Promise<CodegenResult>((resolve, reject) => {
      // Let the loading state paint before the main thread is busy
      window.setTimeout(() => {
        if (cancelled) return;
        try {
          resolve(runCodegen(target, diagram, options, onProgress));
        } catch (error) {
          reject(error);
        }
      }, 50);
    });
    return { promise, cancel: () => (cancelled = true) };
  }

  const id = nextId++;
  busyId = id;
  let settled = false;
  const promise = new Promise<CodegenResult>((resolve, reject) => {
    current.onmessage = (event: MessageEvent<CodegenWorkerResponse>) => {
      const message = event.data;
      if (message.id !== id || settled) return;
      if (message.type === "progress") {
        onProgress(message.stage, message.done, message.total);
        return;
      }
      settled = true;
      busyId = null;
      if (message.type === "done") resolve(message.result);
      else reject(new Error(message.message));
    };
    current.onerror = (event) => {
      if (settled) return;
      settled = true;
      busyId = null;
      worker?.terminate();
      worker = null;
      reject(new Error(event.message || "The code generation worker failed to load."));
    };
    const request: CodegenWorkerRequest = { id, targetId: target.id, diagram, options };
    try {
      current.postMessage(request);
    } catch {
      // The diagram could not be copied to the worker: generate on the main thread instead
      busyId = null;
      window.setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          resolve(runCodegen(target, diagram, options, onProgress));
        } catch (error) {
          reject(error);
        }
      }, 50);
    }
  });
  return {
    promise,
    cancel: () => {
      if (settled) return;
      settled = true;
      if (busyId === id && worker === current) {
        current.terminate();
        worker = null;
        busyId = null;
      }
    },
  };
}
