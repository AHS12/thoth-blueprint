// Runs framework code generation off the main thread, so the dialog stays responsive
// (and its progress keeps moving) while thousands of tables are processed.

import { runCodegen } from "@/lib/codegen/core/run";
import { getCodegenTarget } from "@/lib/codegen/registry";
import type { CodegenWorkerRequest, CodegenWorkerResponse } from "@/lib/codegen/worker-types";

const post = (message: CodegenWorkerResponse) => self.postMessage(message);

self.onmessage = (event: MessageEvent<CodegenWorkerRequest>) => {
  const { id, targetId, diagram, options } = event.data;
  const target = getCodegenTarget(targetId);
  if (!target) {
    post({ id, type: "error", message: `Unknown framework "${targetId}".` });
    return;
  }

  // Throttle progress messages: at most one every 100 ms, plus every stage change
  let lastStage = "";
  let lastSent = 0;
  const progress = (stage: string, done?: number, total?: number) => {
    const now = performance.now();
    if (stage === lastStage && now - lastSent < 100 && done !== total) return;
    lastStage = stage;
    lastSent = now;
    post({ id, type: "progress", stage, done, total });
  };

  try {
    const result = runCodegen(target, diagram, options, progress);
    post({ id, type: "done", result });
  } catch (error) {
    post({ id, type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
