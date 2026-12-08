import { CheckpointHistoryDialog } from "@/components/CheckpointHistoryDialog";
import { CheckpointSettingsDialog } from "@/components/CheckpointSettingsDialog";
import { ManualCheckpointDialog } from "@/components/ManualCheckpointDialog";
import { Button } from "@/components/ui/button";
import { entityLabel, getDialect } from "@/lib/dialects";
import { mongoDiagramToFirestore, sqlDiagramToFirestore, sqlDiagramToMongo } from "@/lib/document/transforms";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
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
import { shortcutLabel } from "@/lib/commands/shortcuts";
import { useUiRequest, useUiStore, type UiRequest } from "@/store/uiStore";
import { type DiagramCheckpoint, type EdgeLabelMode, type EdgeMarkerStyle } from "@/lib/types";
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
  const diagramsMap = useStore((state) => state.diagramsMap);

  const diagram = useMemo(() =>
    diagramsMap.get(selectedDiagramId || 0),
    [diagramsMap, selectedDiagramId]
  );

  const {
    moveDiagramToTrash,
    setSelectedDiagramId,
    undoDelete,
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
      undoDelete: state.undoDelete,
      settings: state.settings,
      updateSettings: state.updateSettings,
      setIsRelationshipDialogOpen: state.setIsRelationshipDialogOpen,
      createCheckpoint: state.createCheckpoint,
      listCheckpoints: state.listCheckpoints,
      restoreCheckpoint: state.restoreCheckpoint,
      runCheckpointMigration: state.runCheckpointMigration,
    }))
  );

  const { setTheme } = useTheme();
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
        <MenubarTrigger className="px-2" data-tour="editor-file-menu">File</MenubarTrigger>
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
          {diagram.dbType !== "firestore" && (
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
                <AlertDialogAction onClick={handleDeleteDiagram}>Move to Trash</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger className="px-2" data-tour="editor-edit-menu">Edit</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={undoDelete} disabled={isLocked}>
            Undo Delete {entityLabel(diagram.dbType)} <MenubarShortcut>{shortcutLabel("edit.undoDelete")}</MenubarShortcut>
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
        <MenubarTrigger className="px-2">View</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => onSetSidebarState("hidden")}>
            Hide Sidebar
          </MenubarItem>
          <MenubarCheckboxItem
            checked={settings.focusTableDuringSelection}
            onCheckedChange={(checked) => updateSettings({ focusTableDuringSelection: checked })}
          >
            Focus During Table Selection
          </MenubarCheckboxItem>
          <MenubarCheckboxItem
            checked={settings.focusRelDuringSelection}
            onCheckedChange={(checked) => updateSettings({ focusRelDuringSelection: checked })}
          >
            Focus During Relationship Selection
          </MenubarCheckboxItem>
          <MenubarSeparator />
          <MenubarCheckboxItem
            checked={settings.enableFreePanning}
            onCheckedChange={(checked) => updateSettings({ enableFreePanning: checked })}
          >
            Enable Free Panning
          </MenubarCheckboxItem>
          <MenubarSeparator />
          <MenubarCheckboxItem
            checked={settings.rememberLastPosition}
            onCheckedChange={(checked) => updateSettings({ rememberLastPosition: checked })}
          >
            Remember Last Editor Position
          </MenubarCheckboxItem>
          <MenubarSeparator />
          <MenubarCheckboxItem
            checked={settings.allowTableOverlapDuringCreation}
            onCheckedChange={(checked) => updateSettings({ allowTableOverlapDuringCreation: checked })}
          >
            Allow Table Overlap During Creation
          </MenubarCheckboxItem>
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
        <MenubarTrigger className="px-2">Settings</MenubarTrigger>
        <MenubarContent>
          <MenubarSub>
            <MenubarSubTrigger>Theme</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarItem onClick={() => setTheme("light")}>
                Light
              </MenubarItem>
              <MenubarItem onClick={() => setTheme("dark")}>
                Dark
              </MenubarItem>
              <MenubarItem onClick={() => setTheme("system")}>
                System
              </MenubarItem>
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSeparator />
          <MenubarCheckboxItem
            checked={settings.exportForeignKeyConstraint}
            onCheckedChange={(checked) => updateSettings({ exportForeignKeyConstraint: checked })}
          >
            Export Foreign Key Constraint
          </MenubarCheckboxItem>
          <MenubarCheckboxItem
            checked={settings.showMinimap}
            onCheckedChange={(checked) => updateSettings({ showMinimap: checked })}
          >
            Show Minimap <MenubarShortcut>{shortcutLabel("view.toggleMinimap")}</MenubarShortcut>
          </MenubarCheckboxItem>
          <MenubarCheckboxItem
            checked={settings.showRendererStats}
            onCheckedChange={(checked) => updateSettings({ showRendererStats: checked })}
          >
            Show Renderer Stats
          </MenubarCheckboxItem>
          {!isInstalled && (
            <MenubarItem onClick={onInstallAppRequest}>
              Install App
            </MenubarItem>
          )}
          <MenubarSeparator />
          <MenubarCheckboxItem
            checked={settings.checkpoints.enabled}
            onCheckedChange={(checked) => updateCheckpointSettings({ enabled: checked })}
          >
            Enable Automatic Checkpoints
          </MenubarCheckboxItem>
          <MenubarItem onClick={() => setIsCheckpointSettingsOpen(true)}>
            Checkpoint Settings
          </MenubarItem>
          <MenubarSub>
            <MenubarSubTrigger>Sidebar Scale</MenubarSubTrigger>
            <MenubarSubContent className="p-3 min-w-[220px]">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Sidebar Scale</Label>
                  <span className="text-xs text-muted-foreground">{Math.round(settings.sidebarScale * 100)}%</span>
                </div>
                <Slider
                  min={0.75}
                  max={1.5}
                  step={0.05}
                  value={[settings.sidebarScale]}
                  onValueChange={(value) => updateSettings({ sidebarScale: value[0] ?? 1 })}
                />
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Compact</span>
                  <span>Larger</span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => updateSettings({ sidebarScale: 1 })}
                  className="w-full"
                >
                  Reset to 100%
                </Button>
              </div>
            </MenubarSubContent>
          </MenubarSub>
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
        <MenubarTrigger className="px-2" data-tour="editor-help-menu">Help</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => useUiStore.getState().setPaletteOpen(true)}>
            Command Palette <MenubarShortcut>{shortcutLabel("app.commandPalette")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onViewHelpCenter}>Help Center</MenubarItem>
          <MenubarItem onClick={onCheckForUpdate}>Check for Updates</MenubarItem>
          <MenubarItem onClick={onViewAbout}>About</MenubarItem>
          <MenubarItem onClick={onViewWhatsNew}>What's New</MenubarItem>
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