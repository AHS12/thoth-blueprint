import { i18n } from "@/i18n";
import { isImportCancelled, throwIfCancelled } from "@/lib/importer/yield";
import { type DatabaseType, type Diagram } from "@/lib/types";
import { useStore } from "@/store/store";
import { showError, showInfo, showSuccess } from "@/utils/toast";
import { toast } from "sonner";
import { create } from "zustand";

/**
 * The running diagram import, kept outside the Import dialog so it can outlive it: the dialog can be
 * closed while a large import runs, a small indicator shows its progress with a Cancel button, and
 * when it finishes in the background the new diagram is saved without pulling the user out of what
 * they're doing (a toast offers to open it). Nothing is saved until the import has fully succeeded,
 * so a cancelled or failed import leaves no partial diagram.
 */

export type ImportJobStatus = "running" | "done" | "failed" | "cancelled";

// The parsers report progress in English (they also run where i18n isn't loaded); their fixed
// labels are translated here, and anything unknown is shown as it is.
const PROGRESS_LABELS = {
  "Parsing DBML content": "io:importProgress.parsingDbml",
  "Processing schemas": "io:importProgress.processingSchemas",
  "Creating tables": "io:importProgress.creatingTables",
  "Creating relationships": "io:importProgress.creatingRelationships",
  "Finalizing layout": "io:importProgress.finalizingLayout",
} as const;

function localizeProgressLabel(label: string): string {
  const parsed = /^Parsed (\d+)\/(\d+) tables$/.exec(label);
  if (parsed) return i18n.t("io:importProgress.parsedTables", { done: parsed[1], total: parsed[2] });
  const key = PROGRESS_LABELS[label.replace(/(\.\.\.|…)$/, "") as keyof typeof PROGRESS_LABELS];
  return key ? i18n.t(key) : label;
}

export interface ImportJob {
  id: number;
  name: string;
  status: ImportJobStatus;
  /** 0-100. */
  progress: number;
  label: string;
  /** Set when the import failed: the parser's message, and the line it names if any. */
  error?: { message: string; line?: number | undefined };
  /** Set when it finished: the new diagram. */
  diagramId?: number;
}

/** What an import task produces. `message` is the success summary ("Imported 12 tables…"). */
export interface ImportResult {
  name: string;
  dbType: DatabaseType;
  data: Diagram["data"];
  message?: string;
}

export type ReportProgress = (progress: number, label?: string) => void;

interface ImportJobState {
  job: ImportJob | null;
  /** Whether the Import dialog is open, so a finished import knows whether to open the diagram. */
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
  /** Forgets a finished, failed or cancelled job (a running one is kept). */
  clearJob: () => void;
}

export const useImportJob = create<ImportJobState>((set, get) => ({
  job: null,
  dialogOpen: false,
  setDialogOpen: (open) => set({ dialogOpen: open }),
  clearJob: () => {
    if (get().job?.status !== "running") set({ job: null });
  },
}));

let controller: AbortController | null = null;
let nextId = 1;
/** Progress updates are throttled: the importers report once per table, React needs far fewer. */
const PROGRESS_INTERVAL_MS = 100;

function update(id: number, patch: Partial<ImportJob>): void {
  const { job } = useImportJob.getState();
  if (!job || job.id !== id) return;
  useImportJob.setState({ job: { ...job, ...patch } });
}

function errorLine(message: string): number | undefined {
  const match = /line[:\s]+(\d+)/i.exec(message) ?? /\((\d+):(\d+)\)/.exec(message);
  return match?.[1] ? Number(match[1]) : undefined;
}

export function isImportRunning(): boolean {
  return useImportJob.getState().job?.status === "running";
}

/** Stops the running import. Nothing from it is saved. */
export function cancelImport(): void {
  controller?.abort();
}

/**
 * Runs `task` as the import job. Only one import runs at a time; starting another while one runs
 * does nothing. Resolves when the job has finished, failed or been cancelled.
 */
export async function runImport(
  name: string,
  task: (signal: AbortSignal, report: ReportProgress) => Promise<ImportResult>,
): Promise<void> {
  if (isImportRunning()) return;
  const id = nextId++;
  const own = new AbortController();
  controller = own;
  useImportJob.setState({ job: { id, name, status: "running", progress: 0, label: i18n.t("io:import.progress.starting") } });

  let lastReport = 0;
  const report: ReportProgress = (progress, label) => {
    const now = performance.now();
    if (progress < 100 && now - lastReport < PROGRESS_INTERVAL_MS) return;
    lastReport = now;
    update(id, { progress, ...(label ? { label: localizeProgressLabel(label) } : {}) });
  };

  try {
    // Import path enforces checkpoint compatibility migration by default.
    await useStore.getState().runCheckpointMigration();
    const result = await task(own.signal, report);
    throwIfCancelled(own.signal);

    const open = useImportJob.getState().dialogOpen;
    const diagramId = await useStore.getState().importDiagram(
      { name: result.name, dbType: result.dbType, data: { ...result.data, isLocked: result.data.isLocked ?? false } },
      { open },
    );
    update(id, { status: "done", progress: 100, diagramId });

    const summary = result.message ?? i18n.t("io:import.summary.generic", { name: result.name });
    if (open) {
      showSuccess(summary);
    } else {
      toast.success(i18n.t("io:import.toast.ready", { name: result.name }), {
        description: summary,
        duration: 12000,
        closeButton: true,
        action: { label: i18n.t("common:actions.open"), onClick: () => useStore.getState().setSelectedDiagramId(diagramId) },
      });
    }
  } catch (error) {
    if (isImportCancelled(error)) {
      update(id, { status: "cancelled" });
      showInfo(i18n.t("io:import.toast.cancelled", { name }));
      return;
    }
    console.error("Import failed:", error);
    const message = error instanceof Error ? error.message : i18n.t("io:import.toast.unknownError");
    update(id, { status: "failed", error: { message, line: errorLine(message) } });
    if (useImportJob.getState().dialogOpen) {
      showError(i18n.t("io:import.toast.failedSeeDetails"));
    } else {
      toast.error(i18n.t("io:import.toast.failedTitle", { name }), {
        description: i18n.t("io:import.toast.failedDescription", { detail: `${message.slice(0, 200)}${message.length > 200 ? "…" : ""}` }),
        duration: 15000,
        closeButton: true,
      });
    }
  } finally {
    if (controller === own) controller = null;
  }
}
