import { exportDbToJson } from "@/lib/backup";
import { type ShortcutId } from "@/lib/commands/shortcuts";
import { entityLabel, getDialect } from "@/lib/dialects";
import { diagramEdges } from "@/lib/document/references";
import { type AppNode, type AppNoteNode, type CanvasBackground, type Diagram, type EdgeLabelMode, type EdgeMarkerStyle } from "@/lib/types";
import { useStore } from "@/store/store";
import { redo, undo } from "@/store/history";
import { useUiStore } from "@/store/uiStore";
import { showSuccess } from "@/utils/toast";
import { bugReportUrl, featureRequestUrl } from "@/lib/reportIssue";
import {
  ArrowLeft,
  Bot,
  BookOpen,
  Boxes,
  Bug,
  Lightbulb,
  Megaphone,
  Code2,
  Copy,
  Database,
  Download,
  FileInput,
  FolderOpen,
  Grid2x2,
  HardDriveDownload,
  HelpCircle,
  History,
  Info,
  Keyboard,
  LayoutGrid,
  Flame,
  Leaf,
  Link2,
  List,
  Lock,
  Map as MapIcon,
  Maximize,
  Monitor,
  Moon,
  Move,
  PanelLeft,
  Pencil,
  Plus,
  SlidersHorizontal,
  RefreshCw,
  Save,
  Settings,
  Sparkles,
  SquareDashed,
  StickyNote,
  Sun,
  Table2,
  Tag,
  Trash2,
  Redo2,
  Undo2,
  Unlock,
  Wand2,
  ZoomIn,
  ZoomOut,
  ClipboardPaste,
  ArrowDownAZ,
  Clock,
  Gauge,
  Languages,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { availableLocales, browserLocale, languagePreference, setLanguage } from "@/i18n";
import { localeInfo } from "@/i18n/locales";
import { type FlowInstance } from "thoth-flow";

export type CommandGroup =
  | "Diagrams"
  | "Tables"
  | "Relationships"
  | "Navigate"
  | "Create"
  | "Diagram"
  | "Edit"
  | "View"
  | "Settings"
  | "Gallery"
  | "Help";

export interface AppCommand {
  id: string;
  title: string;
  group: CommandGroup;
  /** Extra words the search matches, beyond the title. */
  keywords?: string;
  icon?: LucideIcon;
  shortcut?: ShortcutId;
  /** Toggles show a check when on; choices show one on the current option. */
  checked?: boolean;
  /** Why the command can't run right now (shown in the palette, and the shortcut is ignored). */
  disabledReason?: string | null;
  /** Toggles and choices keep the palette open so several can be changed in a row. */
  keepOpen?: boolean;
  /** Tables, relationships and diagrams: listed only when searching, and capped. */
  entity?: boolean;
  /** A second shortcut for another command: never listed in the palette. */
  hidden?: boolean;
  run: () => void;
}

export interface AppCommandDeps {
  view: "gallery" | "editor";
  diagram: Diagram | undefined;
  rfInstance: FlowInstance | null;
  isMobile: boolean;
  isSidebarOpen: boolean;
  setIsSidebarOpen: (open: boolean) => void;
  handleOpenSidebar: () => void;
  isInstalled: boolean;
  onInstallAppRequest: () => void;
  open: {
    addTable: () => void;
    addNote: () => void;
    addZone: () => void;
    export: () => void;
    generateCode: () => void;
    shortcuts: () => void;
    about: () => void;
    helpCenter: () => void;
    whatsNew: () => void;
    checkForUpdate: () => void;
    tour: () => void;
  };
}

const EDGE_LABEL_OPTIONS: readonly { value: EdgeLabelMode; title: string }[] = [
  { value: "off", title: "Off (end markers)" },
  { value: "cardinality", title: "Cardinality" },
  { value: "name", title: "Cardinality + constraint name" },
  { value: "columns", title: "Cardinality + columns" },
];

const BACKGROUND_OPTIONS: readonly { value: CanvasBackground; title: string }[] = [
  { value: "grid", title: "Grid" },
  { value: "dots", title: "Dots" },
  { value: "lines", title: "Lines" },
  { value: "cross", title: "Crosses" },
  { value: "none", title: "None" },
];

const MARKER_OPTIONS: readonly { value: EdgeMarkerStyle; title: string }[] = [
  { value: "chips", title: "1 / N chips" },
  { value: "crowsfoot", title: "Crow's foot" },
];

/** Copies the canvas selection (tables and notes) to the app clipboard. */
function copySelection(rfInstance: FlowInstance | null): void {
  if (!rfInstance) return;
  // The canvas keeps its own selection (several nodes, notes included); copy the
  // store's versions of the selected tables and notes.
  const selectedIds = new Set(rfInstance.getSelection().nodes);
  const { diagramsMap, selectedDiagramId, copyNodes } = useStore.getState();
  const diagram = selectedDiagramId === null ? undefined : diagramsMap.get(selectedDiagramId);
  const selected: (AppNode | AppNoteNode)[] = [
    ...(diagram?.data.nodes ?? []).filter((n) => selectedIds.has(n.id) && !n.data.isDeleted),
    ...(diagram?.data.notes ?? []).filter((n) => selectedIds.has(n.id)),
  ];
  if (selected.length > 0) {
    copyNodes(selected);
    showSuccess(`${selected.length} item(s) copied to clipboard.`);
  }
}

/** Pastes the app clipboard at the last cursor position, or the middle of the view. */
function pasteAtCursor(rfInstance: FlowInstance | null): void {
  if (!rfInstance) return;
  // Read on demand: subscribing would re-render the whole editor on every mouse move.
  const { lastCursorPosition, pasteNodes } = useStore.getState();
  let position;
  if (lastCursorPosition) {
    position = rfInstance.screenToFlowPosition(lastCursorPosition);
  } else {
    const { x, y, zoom } = rfInstance.getViewport();
    position = { x: (window.innerWidth / 2 - x) / zoom, y: (window.innerHeight / 2 - y) / zoom };
  }
  pasteNodes(position);
}

/**
 * Every command the palette lists and the keyboard can run, for the current view. Each one
 * goes through the same store actions and dialogs as the menus, so locks and saving behave
 * exactly as they do there.
 */
export function useAppCommands(deps: AppCommandDeps): AppCommand[] {
  const settings = useStore((state) => state.settings);
  const diagrams = useStore((state) => state.diagrams);
  const clipboardCount = useStore((state) => state.clipboard?.length ?? 0);
  // One command per table and relationship is thousands of objects in a large diagram, rebuilt
  // on every edit (even a viewport save), so they are only built while the palette is open.
  const paletteOpen = useUiStore((state) => state.paletteOpen);
  const { theme, setTheme } = useTheme();
  // `t` changes with the language, so the titles below are rebuilt when it does.
  const { t } = useTranslation();

  return useMemo(() => {
    const store = useStore.getState;
    const send = useUiStore.getState().sendRequest;
    const update = (patch: Parameters<ReturnType<typeof store>["updateSettings"]>[0]) => store().updateSettings(patch);
    const { view, diagram, rfInstance, open } = deps;
    const commands: AppCommand[] = [];
    const add = (command: AppCommand) => commands.push(command);

    // ---- Both views
    add({ id: "app.saveData", title: "Save data (backup of every diagram)", group: "Diagram", icon: HardDriveDownload, keywords: "export backup json download", run: () => void exportDbToJson() });
    for (const option of [
      { value: "light", title: "Light", icon: Sun },
      { value: "dark", title: "Dark", icon: Moon },
      { value: "system", title: "System", icon: Monitor },
    ]) {
      add({ id: `view.theme.${option.value}`, title: `Theme: ${option.title}`, group: "View", icon: option.icon, keywords: "appearance mode color", checked: theme === option.value, keepOpen: true, run: () => setTheme(option.value) });
    }
    // Each language under its own name, with the English name searchable too.
    const preference = languagePreference();
    add({ id: "view.language.auto", title: t("language.commandMatchBrowser", { language: localeInfo(browserLocale()).nativeName }), group: "View", icon: Languages, keywords: "language locale translate translation", checked: preference === "auto", keepOpen: true, run: () => void setLanguage("auto") });
    for (const code of availableLocales()) {
      const info = localeInfo(code);
      add({ id: `view.language.${code}`, title: t("language.command", { language: info.nativeName }), group: "View", icon: Languages, keywords: `language locale translate translation ${info.name} ${code}`, checked: preference === code, keepOpen: true, run: () => void setLanguage(code) });
    }
    add({ id: "app.preferences", title: "Preferences", group: "Settings", icon: SlidersHorizontal, shortcut: "app.preferences", keywords: "settings options configure", run: () => useUiStore.getState().setPreferencesOpen(true) });
    add({ id: "help.shortcuts", title: "Keyboard shortcuts", group: "Help", icon: Keyboard, shortcut: "help.shortcuts", keywords: "keys hotkeys", run: open.shortcuts });
    add({ id: "app.openExample", title: "Open an example diagram", group: "Diagram", icon: Sparkles, keywords: "sample demo template try", run: () => useUiStore.getState().setExamplesOpen(true) });
    add({ id: "help.reportProblem", title: "Report a problem", group: "Help", icon: Bug, keywords: "bug issue feedback github", run: () => window.open(bugReportUrl(), "_blank", "noopener,noreferrer") });
    add({ id: "help.suggestFeature", title: "Suggest a feature", group: "Help", icon: Lightbulb, keywords: "idea request feedback github", run: () => window.open(featureRequestUrl(), "_blank", "noopener,noreferrer") });
    add({ id: "help.announcements", title: "Announcements", group: "Help", icon: Megaphone, keywords: "news updates desktop", run: () => useUiStore.getState().setAnnouncementsOpen(true) });
    add({ id: "help.center", title: "Help center", group: "Help", icon: HelpCircle, keywords: "docs guide", run: open.helpCenter });
    add({ id: "help.whatsNew", title: "What's new", group: "Help", icon: Sparkles, keywords: "changelog release notes", run: open.whatsNew });
    add({ id: "help.tour", title: "Start the product tour", group: "Help", icon: BookOpen, keywords: "onboarding guide", run: open.tour });
    add({ id: "help.update", title: "Check for updates", group: "Help", icon: RefreshCw, keywords: "version upgrade", run: open.checkForUpdate });
    if (!deps.isInstalled) add({ id: "help.install", title: "Install app", group: "Help", icon: Download, keywords: "pwa offline desktop", run: deps.onInstallAppRequest });
    add({ id: "help.about", title: "About ThothBlueprint", group: "Help", icon: Info, keywords: "version", run: open.about });

    // ---- Gallery
    if (view === "gallery") {
      add({ id: "gallery.create", title: "New diagram", group: "Gallery", icon: Plus, keywords: "create blank", run: () => send("gallery.createDiagram") });
      add({ id: "gallery.import", title: "Import diagram", group: "Gallery", icon: FileInput, keywords: "sql dbml json mongodb upload", run: () => send("gallery.importDiagram") });
      add({ id: "gallery.loadSave", title: "Load save file", group: "Gallery", icon: FolderOpen, keywords: "restore backup", run: () => send("gallery.loadSave") });
      add({ id: "gallery.diagrams", title: "Show diagrams", group: "Gallery", icon: LayoutGrid, run: () => send("gallery.showDiagrams") });
      add({ id: "gallery.trash", title: "Show trash", group: "Gallery", icon: Trash2, keywords: "deleted restore", run: () => send("gallery.showTrash") });
      add({ id: "gallery.grid", title: "Grid view", group: "Gallery", icon: Grid2x2, run: () => send("gallery.gridView") });
      add({ id: "gallery.list", title: "List view", group: "Gallery", icon: List, run: () => send("gallery.listView") });
      add({ id: "gallery.sortName", title: "Sort by name", group: "Gallery", icon: ArrowDownAZ, run: () => send("gallery.sortByName") });
      add({ id: "gallery.sortModified", title: "Sort by last modified", group: "Gallery", icon: Clock, run: () => send("gallery.sortByModified") });
    }

    // ---- Diagrams to open (gallery) or switch to (editor)
    // Most recently edited first: only the first few are listed until the search narrows them.
    const byRecent = [...diagrams].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    for (const other of byRecent) {
      if (other.deletedAt || other.id === undefined || other.id === diagram?.id) continue;
      const id = other.id;
      add({
        id: `diagram.open.${id}`,
        title: view === "gallery" ? `Open ${other.name}` : `Switch to ${other.name}`,
        group: "Diagrams",
        icon: Database,
        keywords: `${other.dbType} diagram`,
        entity: true,
        run: () => store().setSelectedDiagramId(id),
      });
    }

    if (view !== "editor" || !diagram) return commands;

    // ---- Editor
    const dialect = getDialect(diagram.dbType);
    const entity = entityLabel(diagram.dbType);
    const entityLower = entity.toLowerCase();
    const locked = diagram.data.isLocked ?? false;
    const lockReason = locked ? "Unlock the diagram first" : null;
    const viewReason = rfInstance ? null : "The canvas is still loading";

    add({ id: "nav.gallery", title: "Back to gallery", group: "Navigate", icon: ArrowLeft, keywords: "home close diagram", run: () => store().setSelectedDiagramId(null) });

    for (const node of paletteOpen ? diagram.data.nodes ?? [] : []) {
      if (node.data.isDeleted) continue;
      add({
        id: `table.${node.id}`,
        title: node.data.label,
        group: "Tables",
        icon: Table2,
        keywords: `${entityLower} go to`,
        entity: true,
        run: () => store().requestTableFocus(node.id),
      });
    }
    const labels = new Map((paletteOpen ? diagram.data.nodes ?? [] : []).map((n) => [n.id, n.data.label]));
    for (const edge of paletteOpen ? diagramEdges(diagram) : []) {
      const from = labels.get(edge.source);
      const to = labels.get(edge.target);
      if (!from || !to) continue;
      add({
        id: `edge.${edge.id}`,
        title: `${from} → ${to}`,
        group: "Relationships",
        icon: Link2,
        keywords: `${dialect.fieldReferences ? "reference" : "relationship foreign key"} ${edge.data?.constraintName ?? ""}`,
        entity: true,
        run: () => {
          store().setSelectedNodeId(null);
          store().setSelectedEdgeId(edge.id);
        },
      });
    }

    add({ id: "create.table", title: `Add ${entityLower}`, group: "Create", icon: Table2, shortcut: "create.table", keywords: "new table collection", disabledReason: lockReason, run: open.addTable });
    if (dialect.manualRelationships) {
      add({ id: "create.relationship", title: "Add relationship", group: "Create", icon: Link2, keywords: "foreign key fk edge", disabledReason: lockReason, run: () => store().setIsRelationshipDialogOpen(true) });
    }
    add({ id: "create.note", title: "Add note", group: "Create", icon: StickyNote, keywords: "comment sticky", disabledReason: lockReason, run: open.addNote });
    add({ id: "create.zone", title: "Add zone", group: "Create", icon: SquareDashed, keywords: "group area", disabledReason: lockReason, run: open.addZone });
    add({ id: "ai.open", title: "Ask the schema assistant", group: "Create", icon: Bot, shortcut: "ai.open", keywords: "ai chat llm generate", run: () => store().setAiChatPanelOpen(true) });

    add({ id: "edit.undo", title: "Undo", group: "Edit", icon: Undo2, shortcut: "edit.undo", keywords: `restore revert back delete ${entityLower}`, disabledReason: lockReason, run: () => undo() });
    add({ id: "edit.redo", title: "Redo", group: "Edit", icon: Redo2, shortcut: "edit.redo", keywords: "again forward", disabledReason: lockReason, run: () => redo() });
    add({ id: "edit.redoAlt", title: "Redo", group: "Edit", icon: Redo2, shortcut: "edit.redoAlt", hidden: true, disabledReason: lockReason, run: () => redo() });
    add({ id: "edit.copy", title: "Copy selection", group: "Edit", icon: Copy, shortcut: "edit.copy", run: () => copySelection(rfInstance) });
    add({
      id: "edit.paste",
      title: "Paste",
      group: "Edit",
      icon: ClipboardPaste,
      shortcut: "edit.paste",
      disabledReason: lockReason ?? (clipboardCount === 0 ? "Nothing copied yet" : null),
      run: () => pasteAtCursor(rfInstance),
    });

    add({ id: "diagram.export", title: "Export diagram", group: "Diagram", icon: Download, shortcut: "diagram.export", keywords: "sql dbml json svg png mermaid mongosh", run: open.export });
    if (dialect.frameworkCodegen) {
      add({ id: "diagram.codegen", title: "Generate code", group: "Diagram", icon: Code2, keywords: "laravel doctrine typeorm drizzle django gorm models migrations", run: open.generateCode });
    }
    if (!dialect.fieldReferences) {
      add({ id: "diagram.toMongo", title: "Convert to MongoDB", group: "Diagram", icon: Leaf, keywords: "nosql copy", run: () => send("editor.convertToMongo") });
    }
    add({ id: "diagram.rename", title: "Rename diagram", group: "Diagram", icon: Pencil, keywords: "name title", run: () => send("editor.renameDiagram") });
    if (diagram.dbType !== "firestore" && diagram.dbType !== "pocketbase") {
      add({ id: "diagram.toFirestore", title: "Convert to Firestore", group: "Diagram", icon: Flame, keywords: "nosql firebase copy", run: () => send("editor.convertToFirestore") });
    }
    add({ id: "diagram.createCheckpoint", title: "Create checkpoint", group: "Diagram", icon: Save, shortcut: "diagram.createCheckpoint", keywords: "save snapshot version", run: () => send("editor.createCheckpoint") });
    add({ id: "diagram.checkpoints", title: "View checkpoints", group: "Diagram", icon: History, keywords: "history restore snapshot", run: () => send("editor.checkpointHistory") });
    add({ id: "diagram.toggleLock", title: locked ? "Unlock diagram" : "Lock diagram", group: "Diagram", icon: locked ? Unlock : Lock, shortcut: "diagram.toggleLock", keywords: "read only protect", run: () => store().toggleLock() });
    add({ id: "diagram.reorganize", title: `Reorganize ${entity === "Table" ? "tables" : "collections"}`, group: "Diagram", icon: Wand2, keywords: "auto layout arrange", disabledReason: lockReason, run: () => send("editor.reorganize") });
    add({ id: "diagram.trash", title: "Move diagram to trash", group: "Diagram", icon: Trash2, keywords: "delete remove", disabledReason: lockReason, run: () => send("editor.deleteDiagram") });

    add({
      id: "view.toggleSidebar",
      title: "Toggle sidebar",
      group: "View",
      icon: PanelLeft,
      shortcut: "view.toggleSidebar",
      keywords: "panel hide show",
      run: () => (deps.isMobile ? deps.setIsSidebarOpen(!deps.isSidebarOpen) : deps.handleOpenSidebar()),
    });
    add({ id: "view.fit", title: "Fit view", group: "View", icon: Maximize, shortcut: "view.fit", keywords: "zoom reset whole diagram", disabledReason: viewReason, run: () => rfInstance?.fitView({ duration: 200 }) });
    add({ id: "view.zoomIn", title: "Zoom in", group: "View", icon: ZoomIn, shortcut: "view.zoomIn", disabledReason: viewReason, run: () => rfInstance?.zoomIn({ duration: 200 }) });
    add({ id: "view.zoomOut", title: "Zoom out", group: "View", icon: ZoomOut, shortcut: "view.zoomOut", disabledReason: viewReason, run: () => rfInstance?.zoomOut({ duration: 200 }) });
    const toggle = (id: string, title: string, icon: LucideIcon, key: keyof typeof settings, keywords?: string, shortcut?: ShortcutId) => {
      const on = Boolean(settings[key]);
      add({
        id,
        title,
        group: id.startsWith("settings.") ? "Settings" : "View",
        icon,
        checked: on,
        keepOpen: true,
        ...(keywords ? { keywords } : {}),
        ...(shortcut ? { shortcut } : {}),
        run: () => update({ [key]: !on }),
      });
    };
    toggle("view.toggleMinimap", "Minimap", MapIcon, "showMinimap", "overview map", "view.toggleMinimap");
    toggle("view.snapToGrid", "Snap to grid", Grid2x2, "snapToGrid", "align");
    toggle("view.freePanning", "Free panning", Move, "enableFreePanning", "drag pan scroll");
    toggle("view.rendererStats", "Renderer stats", Gauge, "showRendererStats", "fps performance debug");
    toggle("view.focusTable", "Focus table on select", Boxes, "focusTableDuringSelection", "zoom center");
    toggle("view.focusRelationship", "Focus relationship on select", Link2, "focusRelDuringSelection", "zoom center");
    for (const option of EDGE_LABEL_OPTIONS) {
      add({ id: `view.edgeLabels.${option.value}`, title: `Edge labels: ${option.title}`, group: "View", icon: Tag, keywords: "relationship label cardinality", checked: settings.edgeLabels === option.value, keepOpen: true, run: () => update({ edgeLabels: option.value }) });
    }
    for (const option of BACKGROUND_OPTIONS) {
      add({ id: `view.background.${option.value}`, title: `Canvas background: ${option.title}`, group: "View", icon: Grid2x2, keywords: "grid dots lines pattern", checked: settings.canvasBackground === option.value, keepOpen: true, run: () => update({ canvasBackground: option.value }) });
    }
    for (const option of MARKER_OPTIONS) {
      add({ id: `view.markers.${option.value}`, title: `Relationship markers: ${option.title}`, group: "View", icon: Link2, keywords: "cardinality crows foot notation erd", checked: settings.edgeMarkers === option.value, keepOpen: true, run: () => update({ edgeMarkers: option.value }) });
    }

    toggle("settings.exportFk", "Export foreign key constraints", Settings, "exportForeignKeyConstraint", "sql export fk");
    toggle("settings.overlap", "Allow table overlap on create", Settings, "allowTableOverlapDuringCreation", "placement");
    toggle("settings.rememberPosition", "Remember editor position", Settings, "rememberLastPosition", "viewport zoom");
    add({
      id: "settings.autoCheckpoints",
      title: "Automatic checkpoints",
      group: "Settings",
      icon: History,
      keywords: "snapshot backup",
      checked: settings.checkpoints.enabled,
      keepOpen: true,
      run: () => update({ checkpoints: { ...settings.checkpoints, enabled: !settings.checkpoints.enabled } }),
    });
    add({ id: "settings.checkpoints", title: "Checkpoint settings", group: "Settings", icon: Settings, keywords: "interval retention", run: () => send("editor.checkpointSettings") });

    return commands;
  }, [deps, settings, diagrams, clipboardCount, theme, setTheme, paletteOpen, t]);
}
