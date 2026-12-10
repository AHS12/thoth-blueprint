import { CheckpointHistoryDialog } from "@/components/CheckpointHistoryDialog";
import { CheckpointSettingsDialog } from "@/components/CheckpointSettingsDialog";
import { ManualCheckpointDialog } from "@/components/ManualCheckpointDialog";
import { buttonVariants } from "@/components/ui/button";
import { entityLabel, getDialect } from "@/lib/dialects";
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
import { bugReportUrl } from "@/lib/reportIssue";
import { shortcutLabel } from "@/lib/commands/shortcuts";
import { useUiRequest, useUiStore, type UiRequest } from "@/store/uiStore";
import { redo, undo, useHistory } from "@/store/history";
import { type CanvasBackground, type DiagramCheckpoint, type EdgeLabelMode, type EdgeMarkerStyle } from "@/lib/types";
import { useStore, type StoreState } from "@/store/store";
import { showError, showSuccess } from "@/utils/toast";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useRef, useState } from "react";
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
      await useStore.getState().importDiagram({ name: `${diagram.name} (Firestore)`, dbType: "firestore", data });
      showSuccess(
        `Created "${diagram.name} (Firestore)": ${data.nodes.length} collections, ${references} references.` +
        (notes.length ? ` ${notes.join("; ")}.` : ""),
      );
    } catch (error) {
      showError(`Conversion failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  /** Copies this SQL diagram into a new MongoDB diagram; the original is left as it is. */
  const handleConvertToMongo = async () => {
    try {
      const { data, references } = sqlDiagramToMongo(diagram);
      await useStore.getState().importDiagram({ name: `${diagram.name} (MongoDB)`, dbType: "mongodb", data });
      showSuccess(
        `Created "${diagram.name} (MongoDB)": ${data.nodes.length} collections, ${references} references. ` +
        "Right-click a reference to embed it instead.",
      );
    } catch (error) {
      showError(`Conversion failed: ${error instanceof Error ? error.message : String(error)}`);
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
        showSuccess(`Created checkpoint #${checkpoint.checkpointNumber}.`);
        setIsManualCheckpointOpen(false);
      }
    } catch (error) {
      console.error("Failed to create manual checkpoint:", error);
      showError("Failed to create checkpoint.");
    }
  };

  const handleRestoreCheckpoint = async (checkpointId: number) => {
    try {
      const restored = await restoreCheckpoint(checkpointId);
      if (restored) {
        showSuccess("Checkpoint restored successfully.");
        setIsCheckpointHistoryOpen(false);
      }
    } catch (error) {
      console.error("Failed to restore checkpoint:", error);
      showError("Failed to restore checkpoint.");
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
        showSuccess(`Checkpoint migration completed (${result.migratedCount} created).`);
      }
    } catch (error) {
      console.error("Failed to enable checkpoint migration:", error);
      showError("Could not enable checkpoint migration.");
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
        <MenubarTrigger className="px-1.5 sm:px-2" data-tour="editor-file-menu">File</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={onBackToGallery}>
            Back to Gallery
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onExport}>
            Export Diagram <MenubarShortcut>{shortcutLabel("diagram.export")}</MenubarShortcut>
          </MenubarItem>
          {!getDialect(diagram.dbType).fieldReferences && (
            <MenubarItem onClick={handleConvertToMongo}>Convert to MongoDB…</MenubarItem>
          )}
          {diagram.dbType !== "firestore" && diagram.dbType !== "pocketbase" && (
            <MenubarItem onClick={handleConvertToFirestore}>Convert to Firestore…</MenubarItem>
          )}
          {getDialect(diagram.dbType).frameworkCodegen && (
            <MenubarItem onClick={onGenerateCode}>Generate Code…</MenubarItem>
          )}
          <MenubarItem onClick={exportDbToJson}>Save Data</MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={() => setIsManualCheckpointOpen(true)}>
            Create Checkpoint <MenubarShortcut>{shortcutLabel("diagram.createCheckpoint")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem
            onClick={async () => {
              await refreshCheckpoints();
              setIsCheckpointHistoryOpen(true);
            }}
          >
            View Checkpoints
          </MenubarItem>
          <MenubarSeparator />
          <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
            <AlertDialogTrigger asChild>
              <MenubarItem
                onSelect={(e) => e.preventDefault()}
                className="text-destructive focus:text-destructive"
                disabled={isLocked}
              >
                Delete Diagram
              </MenubarItem>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Move to Trash?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will move the "{diagram.name}" diagram to the trash. You can restore it later from the gallery.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={handleDeleteDiagram}>Move to trash</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger className="px-1.5 sm:px-2" data-tour="editor-edit-menu">Edit</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => undo()} disabled={isLocked || !canUndo}>
            Undo <MenubarShortcut>{shortcutLabel("edit.undo")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={() => redo()} disabled={isLocked || !canRedo}>
            Redo <MenubarShortcut>{shortcutLabel("edit.redo")}</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onAddTable} disabled={isLocked}>
            Add {entityLabel(diagram.dbType)} <MenubarShortcut>{shortcutLabel("create.table")}</MenubarShortcut>
          </MenubarItem>
          {getDialect(diagram.dbType).manualRelationships && (
            <MenubarItem onClick={() => setIsRelationshipDialogOpen(true)} disabled={isLocked}>
              Add Relationship
            </MenubarItem>
          )}
          <MenubarItem onClick={onAddNote} disabled={isLocked}>
            Add Note
          </MenubarItem>
          <MenubarItem onClick={onAddZone} disabled={isLocked}>
            Add Zone
          </MenubarItem>
          <MenubarSeparator />
          <MenubarCheckboxItem
            checked={settings.snapToGrid}
            onCheckedChange={(checked) => updateSettings({ snapToGrid: checked })}
          >
            Snap To Editor Grid
          </MenubarCheckboxItem>
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger className="px-1.5 sm:px-2">View</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => onSetSidebarState("hidden")}>
            Hide Sidebar
          </MenubarItem>
          <MenubarCheckboxItem
            checked={settings.showMinimap}
            onCheckedChange={(checked) => updateSettings({ showMinimap: checked })}
          >
            Minimap <MenubarShortcut>{shortcutLabel("view.toggleMinimap")}</MenubarShortcut>
          </MenubarCheckboxItem>
          <MenubarSub>
            <MenubarSubTrigger>Canvas Background</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup
                value={settings.canvasBackground}
                onValueChange={(value) => updateSettings({ canvasBackground: value as CanvasBackground })}
              >
                <MenubarRadioItem value="grid">Grid</MenubarRadioItem>
                <MenubarRadioItem value="dots">Dots</MenubarRadioItem>
                <MenubarRadioItem value="lines">Lines</MenubarRadioItem>
                <MenubarRadioItem value="cross">Crosses</MenubarRadioItem>
                <MenubarRadioItem value="none">None</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSeparator />
          <MenubarSub>
            <MenubarSubTrigger>Relationship Markers</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup
                value={settings.edgeMarkers}
                onValueChange={(value) => updateSettings({ edgeMarkers: value as EdgeMarkerStyle })}
              >
                <MenubarRadioItem value="chips">1 / N Chips</MenubarRadioItem>
                <MenubarRadioItem value="crowsfoot">Crow's Foot</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSub>
            <MenubarSubTrigger>Edge Labels</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup
                value={settings.edgeLabels}
                onValueChange={(value) => updateSettings({ edgeLabels: value as EdgeLabelMode })}
              >
                <MenubarRadioItem value="off">Off (End Markers)</MenubarRadioItem>
                <MenubarRadioItem value="cardinality">Cardinality</MenubarRadioItem>
                <MenubarRadioItem value="name">Cardinality + Constraint Name</MenubarRadioItem>
                <MenubarRadioItem value="columns">Cardinality + Columns</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarSubContent>
          </MenubarSub>
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger className="px-1.5 sm:px-2">Settings</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => useUiStore.getState().setPreferencesOpen(true)}>
            Preferences… <MenubarShortcut>{shortcutLabel("app.preferences")}</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarSub>
            <MenubarSubTrigger>Theme</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
                <MenubarRadioItem value="light">Light</MenubarRadioItem>
                <MenubarRadioItem value="dark">Dark</MenubarRadioItem>
                <MenubarRadioItem value="system">System</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSeparator />
          {!isInstalled && (
            <MenubarItem onClick={onInstallAppRequest}>
              Install App
            </MenubarItem>
          )}
          <MenubarSeparator />
          <MenubarItem onClick={() => setIsCheckpointSettingsOpen(true)}>
            Checkpoint settings…
          </MenubarItem>
          {!isCheckpointMigrationEnabled && (
            <MenubarItem
              onClick={handleEnableCheckpointMigrationNow}
              disabled={isEnablingCheckpointMigration}
            >
              {isEnablingCheckpointMigration
                ? "Enabling Checkpoints..."
                : "Enable Checkpoints Now"}
            </MenubarItem>
          )}
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger className="relative px-1.5 sm:px-2" data-tour="editor-help-menu">
          Help
          {hasUnreadAnnouncements && <span className="absolute right-0.5 top-1 h-1.5 w-1.5 rounded-full bg-primary" aria-label="New announcement" />}
        </MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => useUiStore.getState().setPaletteOpen(true)}>
            Command Palette <MenubarShortcut>{shortcutLabel("app.commandPalette")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onViewHelpCenter}>Help Center</MenubarItem>
          <MenubarItem onClick={onCheckForUpdate}>Check for Updates</MenubarItem>
          <MenubarItem onClick={onViewAbout}>About</MenubarItem>
          <MenubarItem onClick={onViewWhatsNew}>What's New</MenubarItem>
          <MenubarItem onClick={() => useUiStore.getState().setAnnouncementsOpen(true)}>
            Announcements
            {hasUnreadAnnouncements && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />}
          </MenubarItem>
          <MenubarItem onClick={() => useUiStore.getState().setExamplesOpen(true)}>Open an Example…</MenubarItem>
          <MenubarItem onClick={() => window.open(bugReportUrl(), "_blank", "noopener,noreferrer")}>Report a Problem…</MenubarItem>
          <MenubarItem onClick={onViewShortcuts}>
            View Shortcuts <MenubarShortcut>{shortcutLabel("help.shortcuts")}</MenubarShortcut>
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