import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cancelImport, useImportJob } from "@/store/importJob";
import { Loader2 } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

/**
 * Shows an import that keeps running after its dialog was closed, in the gallery and the editor,
 * with a Cancel button. While any import runs, leaving the page asks for confirmation.
 */
export function ImportProgressIndicator() {
  const { t } = useTranslation(["io", "common"]);
  const job = useImportJob((state) => state.job);
  const dialogOpen = useImportJob((state) => state.dialogOpen);
  const running = job?.status === "running";

  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers show the dialog only when returnValue is set.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  if (!running || dialogOpen || !job) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-[60] w-[min(calc(100vw-2rem),24rem)] -translate-x-1/2 rounded-lg border bg-background p-3 shadow-lg"
    >
      <div className="flex items-center gap-2">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />
        <p className="min-w-0 flex-1 truncate text-sm font-medium" title={job.name}>
          {t("import.indicator.title", { name: job.name })}
        </p>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{job.progress}%</span>
        <Button size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-xs" onClick={cancelImport}>
          {t("common:actions.cancel")}
        </Button>
      </div>
      <Progress value={job.progress} className="mt-2 h-1.5" />
      {job.label && <p className="mt-1.5 truncate text-xs text-muted-foreground">{job.label}</p>}
    </div>
  );
}
