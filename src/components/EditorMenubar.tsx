import { CheckpointHistoryDialog } from "@/components/CheckpointHistoryDialog";
import { CheckpointSettingsDialog } from "@/components/CheckpointSettingsDialog";
import { LanguageRadioItems } from "@/components/LanguageSelect";
import { ManualCheckpointDialog } from "@/components/ManualCheckpointDialog";
import { buttonVariants } from "@/components/ui/button";
import { getDialect } from "@/lib/dialects";
import { mongoDiagramToFirestore, sqlDiagramToFirestore, sqlDiagramToMongo } from "@/lib/document/transforms";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from "@/components/ui/menubar";
import { usePWA } from "@/hooks/usePWA";
import { exportDbToJson } from "@/lib/backup";
import { useHasUnreadAnnouncements } from "@/lib/announcements/feed";
import { bugReportUrl, DOCS_URL } from "@/lib/reportIssue";
import { shortcutLabel } from "@/lib/commands/shortcuts";
import { useUiRequest, useUiStore, type UiRequest } from "@/store/uiStore";
import { redo, undo, useHistory } from "@/store/history";
import { type CanvasBackground, type DiagramCheckpoint, type EdgeLabelMode, type EdgeMarkerStyle } from "@/lib/types";
import { useStore, type StoreState } from "@/store/store";
import { showError, showSuccess } from "@/utils/toast";
import { Languages } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";

const CHECKPOINT_MIGRATION_ACK_VERSION_KEY = "checkpointMigrationAcknowledgedVersion";
const CHECKPOINT_MIGRATION_PREFERENCE_KEY = "checkpointMigrationPreference";

interface EditorMenubarProps {
  onAddTable: () => void;
  onAddNote: () => void;
  onAddZone: () => void;
  onSetSidebarState: (state: "docked" | "hidden") => void;
  onExport: () => void;
  onGenerateCode: () => void;
  onCheckForUpdate: () => void;
  onInstallAppRequest: () => void;
  onViewShortcuts: () => void;
  onViewAbout: () => void;
  onViewWhatsNew: () => void;
  onViewHelpCenter: () => void;
}

export default function EditorMenubar({
  onAddTable,
  onAddNote,
  onAddZone,
  onSetSidebarState,
  onExport,
  onGenerateCode,
  onCheckForUpdate,
  onInstallAppRequest,
  onViewShortcuts,
  onViewAbout,
  onViewWhatsNew,
  onViewHelpCenter,
}: EditorMenubarProps) {
  const { t } = useTranslation(["editor", "common"]);
  // The GPU canvas options only make sense on devices with a real GPU.
  const selectedDiagramId = useStore((state) => state.selectedDiagramId);
  const hasUnreadAnnouncements = useHasUnreadAnnouncements();
  const diagramsMap = useStore((state) => state.diagramsMap);

  const diagram = useMemo(() =>
    diagramsMap.get(selectedDiagramId || 0),
    [diagramsMap, selectedDiagramId]
  );

  const {
    moveDiagramToTrash,
    setSelectedDiagramId,
    settings,
    updateSettings,
    setIsRelationshipDialogOpen,
    createCheckpoint,
    listCheckpoints,
    restoreCheckpoint,
    runCheckpointMigration,
  } = useStore(
    useShallow((state: StoreState) => ({
      moveDiagramToTrash: state.moveDiagramToTrash,
      setSelectedDiagramId: state.setSelectedDiagramId,
      settings: state.settings,
      updateSettings: state.updateSettings,
      setIsRelationshipDialogOpen: state.setIsRelationshipDialogOpen,
      createCheckpoint: state.createCheckpoint,
      listCheckpoints: state.listCheckpoints,
      restoreCheckpoint: state.restoreCheckpoint,
      runCheckpointMigration: state.runCheckpointMigration,
    }))
  );

  const { theme, setTheme } = useTheme();
  const canUndo = useHistory((state) => state.canUndo);
  const canRedo = useHistory((state) => state.canRedo);
  const { isInstalled } = usePWA();
  const [isCheckpointHistoryOpen, setIsCheckpointHistoryOpen] = useState(false);
  const [isCheckpointSettingsOpen, setIsCheckpointSettingsOpen] = useState(false);
  const [isManualCheckpointOpen, setIsManualCheckpointOpen] = useState(false);
  const [isEnablingCheckpointMigration, setIsEnablingCheckpointMigration] = useState(false);
  const [isCheckpointMigrationEnabled, setIsCheckpointMigrationEnabled] = useState(
    () => localStorage.getItem(CHECKPOINT_MIGRATION_PREFERENCE_KEY) === "enabled",
  );
  const [checkpoints, setCheckpoints] = useState<DiagramCheckpoint[]>([]);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  // Commands from the palette (Ctrl/⌘ + K); the handler is filled in below, once the diagram is known.
  const handlePaletteRequest = useRef<(request: UiRequest) => void>(() => undefined);
  useUiRequest(
    ["editor.createCheckpoint", "editor.checkpointHistory", "editor.checkpointSettings", "editor.deleteDiagram", "editor.convertToMongo", "editor.convertToFirestore"],
    (request) => handlePaletteRequest.current(request),
  );

  useEffect(() => {
    const refreshMigrationEnabledState = () => {
      setIsCheckpointMigrationEnabled(
        localStorage.getItem(CHECKPOINT_MIGRATION_PREFERENCE_KEY) === "enabled",
      );
    };

    window.addEventListener("storage", refreshMigrationEnabledState);
    window.addEventListener("focus", refreshMigrationEnabledState);
    document.addEventListener("visibilitychange", refreshMigrationEnabledState);

    return () => {
      window.removeEventListener("storage", refreshMigrationEnabledState);
      window.removeEventListener("focus", refreshMigrationEnabledState);
      document.removeEventListener("visibilitychange", refreshMigrationEnabledState);
    };
  }, []);

  if (!diagram) return null;
  const isLocked = diagram.data.isLocked ?? false;

  /** Copies this SQL or MongoDB diagram into a new Firestore diagram; the original is left as it is. */
  const handleConvertToFirestore = async () => {
    try {
      const { data, references, notes } = diagram.dbType === "mongodb" ? mongoDiagramToFirestore(diagram) : sqlDiagramToFirestore(diagram);
      const name = `${diagram.name} (Firestore)`;
      await useStore.getState().importDiagram({ name, dbType: "firestore", data });
      // The notes come from the converter and stay English.
      showSuccess(
        t("convert.createdFirestore", {
          name,
          collections: t("convert.collections", { count: data.nodes.length }),
          references: t("convert.references", { count: references }),
        }) + (notes.length ? ` ${notes.join("; ")}.` : ""),
      );
    } catch (error) {
      showError(t("convert.failed", { message: error instanceof Error ? error.message : String(error) }));
    }
  };

  /** Copies this SQL diagram into a new MongoDB diagram; the original is left as it is. */
  const handleConvertToMongo = async () => {
    try {
      const { data, references } = sqlDiagramToMongo(diagram);
      const name = `${diagram.name} (MongoDB)`;
      await useStore.getState().importDiagram({ name, dbType: "mongodb", data });
      showSuccess(
        t("convert.createdMongo", {
          name,
          collections: t("convert.collections", { count: data.nodes.length }),
          references: t("convert.references", { count: references }),
        }),
      );
    } catch (error) {
      showError(t("convert.failed", { message: error instanceof Error ? error.message : String(error) }));
    }
  };

  const handleDeleteDiagram = () => {
    if (diagram) {
      moveDiagramToTrash(diagram.id!);
      setSelectedDiagramId(null);
    }
  };

  const onBackToGallery = () => {
    setSelectedDiagramId(null);
  };

  const refreshCheckpoints = async () => {
    const list = await listCheckpoints(diagram.id);
    setCheckpoints(list);
  };

  const handleCreateManualCheckpoint = async (label?: string) => {
    try {
      const checkpoint = await createCheckpoint("manual", "manual-user-action", label);
      if (checkpoint) {
        showSuccess(t("checkpoints.created", { number: checkpoint.checkpointNumber }));
        setIsManualCheckpointOpen(false);
      }
    } catch (error) {
      console.error("Failed to create manual checkpoint:", error);
      showError(t("checkpoints.createFailed"));
    }
  };

  const handleRestoreCheckpoint = async (checkpointId: number) => {
    try {
      const restored = await restoreCheckpoint(checkpointId);
      if (restored) {
        showSuccess(t("checkpoints.restored"));
        setIsCheckpointHistoryOpen(false);
      }
    } catch (error) {
      console.error("Failed to restore checkpoint:", error);
      showError(t("checkpoints.restoreFailed"));
    }
  };

  const handleEnableCheckpointMigrationNow = async () => {
    if (isCheckpointMigrationEnabled || isEnablingCheckpointMigration) {
      return;
    }

    setIsEnablingCheckpointMigration(true);
    try {
      // Keep the menu action consistent with the modal flow.
      exportDbToJson();

      const result = await runCheckpointMigration();
      updateCheckpointSettings({ enabled: true });
      const currentVersion =
        typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.0.0";
      localStorage.setItem(CHECKPOINT_MIGRATION_PREFERENCE_KEY, "enabled");
      localStorage.setItem(CHECKPOINT_MIGRATION_ACK_VERSION_KEY, currentVersion);
      setIsCheckpointMigrationEnabled(true);
      if (!result.skipped) {
        showSuccess(t("checkpoints.migrationCompletedShort", { count: result.migratedCount }));
      }
    } catch (error) {
      console.error("Failed to enable checkpoint migration:", error);
      showError(t("checkpoints.migrationFailed"));
    } finally {
      setIsEnablingCheckpointMigration(false);
    }
  };

  handlePaletteRequest.current = (request) => {
    switch (request) {
      case "editor.createCheckpoint": setIsManualCheckpointOpen(true); break;
      case "editor.checkpointHistory": void refreshCheckpoints().then(() => setIsCheckpointHistoryOpen(true)); break;
      case "editor.checkpointSettings": setIsCheckpointSettingsOpen(true); break;
      case "editor.deleteDiagram": if (!isLocked) setIsDeleteDialogOpen(true); break;
      case "editor.convertToMongo": void handleConvertToMongo(); break;
      case "editor.convertToFirestore": void handleConvertToFirestore(); break;
      default: break;
    }
  };

  const updateCheckpointSettings = (overrides: Partial<typeof settings.checkpoints>) => {
    updateSettings({
      checkpoints: {
        ...settings.checkpoints,
        ...overrides,
      },
    });
  };

  return (
    <Menubar className="rounded-none border-none bg-transparent">
      <MenubarMenu>
        <MenubarTrigger className="px-1.5 sm:px-2" data-tour="editor-file-menu">{t("menu.file.title")}</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={onBackToGallery}>
            {t("menu.file.backToGallery")}
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onExport}>
            {t("menu.file.exportDiagram")} <MenubarShortcut>{shortcutLabel("diagram.export")}</MenubarShortcut>
          </MenubarItem>
          {!getDialect(diagram.dbType).fieldReferences && (
            <MenubarItem onClick={handleConvertToMongo}>{t("menu.file.convertToMongo")}</MenubarItem>
          )}
          {diagram.dbType !== "firestore" && diagram.dbType !== "pocketbase" && (
            <MenubarItem onClick={handleConvertToFirestore}>{t("menu.file.convertToFirestore")}</MenubarItem>
          )}
          {getDialect(diagram.dbType).frameworkCodegen && (
            <MenubarItem onClick={onGenerateCode}>{t("menu.file.generateCode")}</MenubarItem>
          )}
          <MenubarItem onClick={exportDbToJson}>{t("menu.file.saveData")}</MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={() => setIsManualCheckpointOpen(true)}>
            {t("menu.file.createCheckpoint")} <MenubarShortcut>{shortcutLabel("diagram.createCheckpoint")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem
            onClick={async () => {
              await refreshCheckpoints();
              setIsCheckpointHistoryOpen(true);
            }}
          >
            {t("menu.file.viewCheckpoints")}
          </MenubarItem>
          <MenubarSeparator />
          <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
            <AlertDialogTrigger asChild>
              <MenubarItem
                onSelect={(e) => e.preventDefault()}
                className="text-destructive focus:text-destructive"
                disabled={isLocked}
              >
                {t("menu.file.deleteDiagram")}
              </MenubarItem>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("deleteDiagram.title")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t("deleteDiagram.description", { name: diagram.name })}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("common:actions.cancel")}</AlertDialogCancel>
                <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={handleDeleteDiagram}>{t("deleteDiagram.confirm")}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger className="px-1.5 sm:px-2" data-tour="editor-edit-menu">{t("menu.edit.title")}</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => undo()} disabled={isLocked || !canUndo}>
            {t("common:actions.undo")} <MenubarShortcut>{shortcutLabel("edit.undo")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={() => redo()} disabled={isLocked || !canRedo}>
            {t("common:actions.redo")} <MenubarShortcut>{shortcutLabel("edit.redo")}</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onAddTable} disabled={isLocked}>
            {getDialect(diagram.dbType).entityNoun === "collection" ? t("actions.addCollection") : t("actions.addTable")} <MenubarShortcut>{shortcutLabel("create.table")}</MenubarShortcut>
          </MenubarItem>
          {getDialect(diagram.dbType).manualRelationships && (
            <MenubarItem onClick={() => setIsRelationshipDialogOpen(true)} disabled={isLocked}>
              {t("actions.addRelationship")}
            </MenubarItem>
          )}
          <MenubarItem onClick={onAddNote} disabled={isLocked}>
            {t("actions.addNote")}
          </MenubarItem>
          <MenubarItem onClick={onAddZone} disabled={isLocked}>
            {t("actions.addZone")}
          </MenubarItem>
          <MenubarSeparator />
          <MenubarCheckboxItem
            checked={settings.snapToGrid}
            onCheckedChange={(checked) => updateSettings({ snapToGrid: checked })}
          >
            {t("menu.edit.snapToGrid")}
          </MenubarCheckboxItem>
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger className="px-1.5 sm:px-2">{t("menu.view.title")}</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => onSetSidebarState("hidden")}>
            {t("menu.view.hideSidebar")}
          </MenubarItem>
          <MenubarCheckboxItem
            checked={settings.showMinimap}
            onCheckedChange={(checked) => updateSettings({ showMinimap: checked })}
          >
            {t("menu.view.minimap")} <MenubarShortcut>{shortcutLabel("view.toggleMinimap")}</MenubarShortcut>
          </MenubarCheckboxItem>
          <MenubarSub>
            <MenubarSubTrigger>{t("menu.view.canvasBackground")}</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup
                value={settings.canvasBackground}
                onValueChange={(value) => updateSettings({ canvasBackground: value as CanvasBackground })}
              >
                <MenubarRadioItem value="grid">{t("menu.view.background.grid")}</MenubarRadioItem>
                <MenubarRadioItem value="dots">{t("menu.view.background.dots")}</MenubarRadioItem>
                <MenubarRadioItem value="lines">{t("menu.view.background.lines")}</MenubarRadioItem>
                <MenubarRadioItem value="cross">{t("menu.view.background.cross")}</MenubarRadioItem>
                <MenubarRadioItem value="none">{t("menu.view.background.none")}</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSeparator />
          <MenubarSub>
            <MenubarSubTrigger>{t("menu.view.relationshipMarkers")}</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup
                value={settings.edgeMarkers}
                onValueChange={(value) => updateSettings({ edgeMarkers: value as EdgeMarkerStyle })}
              >
                <MenubarRadioItem value="chips">{t("menu.view.markers.chips")}</MenubarRadioItem>
                <MenubarRadioItem value="crowsfoot">{t("menu.view.markers.crowsfoot")}</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSub>
            <MenubarSubTrigger>{t("menu.view.edgeLabels")}</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup
                value={settings.edgeLabels}
                onValueChange={(value) => updateSettings({ edgeLabels: value as EdgeLabelMode })}
              >
                <MenubarRadioItem value="off">{t("menu.view.labels.off")}</MenubarRadioItem>
                <MenubarRadioItem value="cardinality">{t("menu.view.labels.cardinality")}</MenubarRadioItem>
                <MenubarRadioItem value="name">{t("menu.view.labels.name")}</MenubarRadioItem>
                <MenubarRadioItem value="columns">{t("menu.view.labels.columns")}</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarSubContent>
          </MenubarSub>
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger className="px-1.5 sm:px-2">{t("menu.settings.title")}</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => useUiStore.getState().setPreferencesOpen(true)}>
            {t("menu.settings.preferences")} <MenubarShortcut>{shortcutLabel("app.preferences")}</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarSub>
            <MenubarSubTrigger>{t("menu.settings.theme")}</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
                <MenubarRadioItem value="light">{t("menu.settings.themes.light")}</MenubarRadioItem>
                <MenubarRadioItem value="dark">{t("menu.settings.themes.dark")}</MenubarRadioItem>
                <MenubarRadioItem value="system">{t("menu.settings.themes.system")}</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSub>
            <MenubarSubTrigger>
              <Languages className="me-2 h-4 w-4" />
              {t("common:language.label")}
            </MenubarSubTrigger>
            <MenubarSubContent>
              <LanguageRadioItems Group={MenubarRadioGroup} Item={MenubarRadioItem} />
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSeparator />
          {!isInstalled && (
            <MenubarItem onClick={onInstallAppRequest}>
              {t("menu.settings.installApp")}
            </MenubarItem>
          )}
          <MenubarSeparator />
          <MenubarItem onClick={() => setIsCheckpointSettingsOpen(true)}>
            {t("menu.settings.checkpointSettings")}
          </MenubarItem>
          {!isCheckpointMigrationEnabled && (
            <MenubarItem
              onClick={handleEnableCheckpointMigrationNow}
              disabled={isEnablingCheckpointMigration}
            >
              {isEnablingCheckpointMigration
                ? t("menu.settings.enablingCheckpoints")
                : t("menu.settings.enableCheckpoints")}
            </MenubarItem>
          )}
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger className="relative px-1.5 sm:px-2" data-tour="editor-help-menu">
          {t("menu.help.title")}
          {hasUnreadAnnouncements && <span className="absolute end-0.5 top-1 h-1.5 w-1.5 rounded-full bg-primary" aria-label={t("menu.help.newAnnouncement")} />}
        </MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => useUiStore.getState().setPaletteOpen(true)}>
            {t("menu.help.commandPalette")} <MenubarShortcut>{shortcutLabel("app.commandPalette")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onViewHelpCenter}>{t("menu.help.helpCenter")}</MenubarItem>
          <MenubarItem onClick={() => window.open(DOCS_URL, "_blank", "noopener,noreferrer")}>{t("menu.help.documentation")}</MenubarItem>
          <MenubarItem onClick={onCheckForUpdate}>{t("menu.help.checkForUpdates")}</MenubarItem>
          <MenubarItem onClick={onViewAbout}>{t("menu.help.about")}</MenubarItem>
          <MenubarItem onClick={onViewWhatsNew}>{t("menu.help.whatsNew")}</MenubarItem>
          <MenubarItem onClick={() => useUiStore.getState().setAnnouncementsOpen(true)}>
            {t("menu.help.announcements")}
            {hasUnreadAnnouncements && <span className="ms-auto h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />}
          </MenubarItem>
          <MenubarItem onClick={() => useUiStore.getState().setExamplesOpen(true)}>{t("menu.help.openExample")}</MenubarItem>
          <MenubarItem onClick={() => window.open(bugReportUrl(), "_blank", "noopener,noreferrer")}>{t("menu.help.reportProblem")}</MenubarItem>
          <MenubarItem onClick={onViewShortcuts}>
            {t("menu.help.viewShortcuts")} <MenubarShortcut>{shortcutLabel("help.shortcuts")}</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>
      <CheckpointHistoryDialog
        isOpen={isCheckpointHistoryOpen}
        onOpenChange={setIsCheckpointHistoryOpen}
        checkpoints={checkpoints}
        onRestore={handleRestoreCheckpoint}
        current={diagram}
        onCreateCheckpoint={() => {
          setIsCheckpointHistoryOpen(false);
          setIsManualCheckpointOpen(true);
        }}
      />
      <CheckpointSettingsDialog
        isOpen={isCheckpointSettingsOpen}
        onOpenChange={setIsCheckpointSettingsOpen}
        settings={settings.checkpoints}
        onSave={(nextSettings) => updateSettings({ checkpoints: nextSettings })}
      />
      <ManualCheckpointDialog
        isOpen={isManualCheckpointOpen}
        onOpenChange={setIsManualCheckpointOpen}
        onCreate={handleCreateManualCheckpoint}
      />
    </Menubar>
  );
}