import { i18n } from "@/i18n";
import { useStore } from "@/store/store";
import { showError, showSuccess } from "@/utils/toast";
import { saveAs } from "file-saver";
import { markSeen } from "./firstRun";
import { db } from "./db";
import { type AiChatSession, type AppState, type Diagram } from "./types";

interface BackupData {
  diagrams: Diagram[];
  appState: AppState[];
  aiChatSessions?: AiChatSession[];
}

export async function exportDbToJson() {
  try {
    const state = useStore.getState();
    const diagrams = state.diagrams;
    const selectedDiagramId = state.selectedDiagramId;
    const aiChatSessions = await db.aiChatSessions.toArray();

    const backupData: BackupData = {
      diagrams,
      appState: [{ key: "selectedDiagramId", value: selectedDiagramId || 0 }],
      aiChatSessions,
    };

    const jsonString = JSON.stringify(backupData, null, 2);
    const blob = new Blob([jsonString], { type: "application/json" });

    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    const seconds = String(now.getSeconds()).padStart(2, "0");
    const timestamp = `${year}${month}${day}_${hours}${minutes}${seconds}`;

    saveAs(blob, `thoth_backup_${timestamp}.thot`);
    // Remembered so the "back up your data" reminder isn't shown to people who already do.
    markSeen("backupMade");
    showSuccess(i18n.t("gallery:backup.downloaded"));
  } catch (error) {
    console.error("Failed to save project data:", error);
    showError(i18n.t("gallery:backup.saveFailed"));
  }
}

export async function importJsonToDb(jsonString: string) {
  try {
    const backupData = JSON.parse(jsonString) as BackupData;

    if (!backupData.diagrams || !Array.isArray(backupData.diagrams)) {
      throw new Error(i18n.t("gallery:backup.invalidFormat"));
    }

    // Process the diagrams to ensure dates are proper Date objects
    const processedDiagrams = backupData.diagrams.map((d: Diagram) => {
      if (d.createdAt) d.createdAt = new Date(d.createdAt);
      if (d.updatedAt) d.updatedAt = new Date(d.updatedAt);
      if (d.deletedAt) d.deletedAt = new Date(d.deletedAt);
      return d;
    });

    let selectedDiagramId: number | null = null;
    if (backupData.appState && Array.isArray(backupData.appState)) {
      const selectedDiagramIdState = backupData.appState.find(
        (state: AppState) => state.key === "selectedDiagramId"
      );
      if (
        selectedDiagramIdState &&
        typeof selectedDiagramIdState.value === "number"
      ) {
        selectedDiagramId = selectedDiagramIdState.value;
      }
    }

    const importedSessions = (backupData.aiChatSessions ?? []).filter(
      (session) =>
        typeof session.diagramId === "number" &&
        processedDiagrams.some((diagram) => diagram.id === session.diagramId),
    );

    await db.transaction(
      "rw",
      db.diagrams,
      db.appState,
      db.aiChatSessions,
      async () => {
        await db.diagrams.clear();
        await db.diagrams.bulkPut(processedDiagrams);
        await db.aiChatSessions.clear();
        if (importedSessions.length > 0) {
          await db.aiChatSessions.bulkPut(importedSessions);
        }
        await db.appState.put({
          key: "selectedDiagramId",
          value: selectedDiagramId || 0,
        });
      },
    );

    useStore.setState({
      diagrams: processedDiagrams,
      diagramsMap: new Map(
        processedDiagrams.map((diagram) => [diagram.id!, diagram]),
      ),
      selectedDiagramId,
      selectedNodeId: null,
      selectedEdgeId: null,
      aiChatPinnedTableIds: [],
      aiChatPanelOpen: false,
      isLoading: false,
    });

    showSuccess(i18n.t("gallery:backup.loaded"));
  } catch (error) {
    console.error("Failed to load save:", error);
    const errorMessage =
      error instanceof Error ? error.message : i18n.t("gallery:backup.unknownError");
    showError(i18n.t("gallery:backup.loadFailed", { message: errorMessage }));
  }
}
