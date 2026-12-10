import { useIsMobile } from "@/hooks/use-mobile";
import { exportDbToJson } from "@/lib/backup";
import { getDialect } from "@/lib/dialects";
import { firstSeenAt, hasSeen, markSeen } from "@/lib/firstRun";
import { requestPersistentStorage } from "@/lib/storagePersistence";
import { useStore } from "@/store/store";
import { toast } from "sonner";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Small, one-time, dismissible tips shown at the moment they are useful, plus the one-time backup
 * reminder. Each is remembered once shown (`seen.hint.*` in localStorage) and never repeats. At most one
 * is shown per change, never on a locked diagram, and none of them blocks anything.
 */
export function OnboardingHints() {
  const isMobile = useIsMobile();
  const { t } = useTranslation("onboarding");
  const diagram = useStore((state) => state.diagramsMap.get(state.selectedDiagramId ?? 0));
  const activeDiagramCount = useStore((state) => state.diagrams.reduce((n, d) => (d.deletedAt ? n : n + 1), 0));
  const lastShownAt = useRef(0);

  const tableCount = diagram ? diagram.data.nodes.filter((node) => !node.data.isDeleted).length : 0;
  const edgeCount = diagram?.data.edges.length ?? 0;
  const isLocked = diagram?.data.isLocked ?? false;
  const dialect = getDialect(diagram?.dbType);
  const noun = dialect.entityNoun;

  // Ask the browser to keep the data once there is some (no prompt in Chromium; others may decide).
  useEffect(() => {
    if (activeDiagramCount === 0 || hasSeen("storagePersistRequested")) return;
    markSeen("storagePersistRequested");
    void requestPersistentStorage();
  }, [activeDiagramCount]);

  useEffect(() => {
    if (!diagram || isLocked) return;
    // Space hints out so two never arrive together.
    if (Date.now() - lastShownAt.current < 8000) return;

    const show = (id: string, message: string, options: Parameters<typeof toast.info>[1] = {}) => {
      if (hasSeen(`hint.${id}`)) return false;
      markSeen(`hint.${id}`);
      lastShownAt.current = Date.now();
      toast.info(message, { duration: 9000, closeButton: true, ...options });
      return true;
    };

    if (tableCount === 1) {
      show(
        "firstTable",
        isMobile
          ? (noun === "collection" ? t("hints.firstCollectionMobile") : t("hints.firstTableMobile"))
          : (noun === "collection" ? t("hints.firstCollection") : t("hints.firstTable")),
      );
      return;
    }
    if (tableCount >= 2 && edgeCount === 0 && dialect.manualRelationships) {
      show("connectTables", t("hints.connectTables"));
    }
  }, [diagram, tableCount, edgeCount, isLocked, isMobile, noun, dialect.manualRelationships, t]);

  // Diagrams live only in this browser: remind once, after real use, if no backup was ever made.
  useEffect(() => {
    if (activeDiagramCount === 0 || hasSeen("backupMade") || hasSeen("hint.backupReminder")) return;
    const seenAt = firstSeenAt();
    const usedForAWhile = activeDiagramCount >= 3 || (seenAt !== null && Date.now() - seenAt.getTime() > SEVEN_DAYS_MS);
    if (!usedForAWhile) return;
    markSeen("hint.backupReminder");
    toast(t("hints.backupReminder"), {
      duration: 15000,
      closeButton: true,
      action: { label: t("hints.backUpNow"), onClick: () => void exportDbToJson() },
    });
  }, [activeDiagramCount, t]);

  return null;
}
