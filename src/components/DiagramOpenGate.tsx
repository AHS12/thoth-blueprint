import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Diagrams at or above this many tables get a loading screen while they open. */
const LARGE_DIAGRAM_TABLES = 300;

type Phase = "cover" | "mount" | "done";

interface DiagramOpenGateProps {
  diagramId: number;
  name: string;
  tableCount: number;
  relationshipCount: number;
  children: ReactNode;
}

/** Runs `callback` once the browser has painted the current state. */
function afterPaint(callback: () => void): () => void {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    callback();
  };
  let second = 0;
  const first = requestAnimationFrame(() => {
    second = requestAnimationFrame(run);
  });
  // Browsers pause animation frames in background tabs; never wait on them alone.
  const fallback = setTimeout(run, 250);
  return () => {
    done = true;
    cancelAnimationFrame(first);
    cancelAnimationFrame(second);
    clearTimeout(fallback);
  };
}

/**
 * Covers the two waits when a large diagram opens: leaving the gallery, and
 * the editor building its canvas and sidebar.
 *
 * Mounting the editor blocks the main thread, so nothing can be painted while
 * it runs. The gate therefore paints the loading screen first, mounts the
 * editor underneath it on a later frame, and removes the screen once the
 * editor's first frame is on screen. Small diagrams skip all of this.
 */
export function DiagramOpenGate({ diagramId, name, tableCount, relationshipCount, children }: DiagramOpenGateProps) {
  const { t } = useTranslation("editor");
  const initialPhase = (): Phase => (tableCount >= LARGE_DIAGRAM_TABLES ? "cover" : "done");
  const [phase, setPhase] = useState<Phase>(initialPhase);
  const [shownId, setShownId] = useState(diagramId);

  // Restart when another diagram is opened. Only the size at that moment
  // matters; adding tables while editing must not bring the screen back.
  if (shownId !== diagramId) {
    setShownId(diagramId);
    setPhase(initialPhase());
  }

  useEffect(() => {
    if (phase === "cover") return afterPaint(() => setPhase("mount"));
    if (phase === "mount") return afterPaint(() => setPhase("done"));
    return undefined;
  }, [phase, shownId]);

  return (
    <>
      {phase !== "cover" && children}
      {phase !== "done" && (
        <div
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-background px-6 text-center"
          role="status"
          aria-live="polite"
        >
          <div className="space-y-1">
            <p className="text-base font-semibold text-foreground">{t("openGate.title", { name })}</p>
            <p className="text-sm text-muted-foreground">
              {t("openGate.tables", { count: tableCount })} · {t("openGate.relationships", { count: relationshipCount })}
            </p>
          </div>
          <div className="h-1.5 w-64 max-w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full w-2/5 rounded-full bg-primary"
              style={{ animation: "indeterminate-progress 1.2s ease-in-out infinite", willChange: "transform" }}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t("openGate.preparing")}</p>
        </div>
      )}
    </>
  );
}
