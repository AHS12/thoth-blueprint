import { exportDbToJson } from "@/lib/backup";
import { conversionTargets } from "@/lib/convert";
import { type CommandsKey, type ShortcutId } from "@/lib/commands/shortcuts";
import { entityLabel, getDialect } from "@/lib/dialects";
import { diagramEdges } from "@/lib/document/references";
import { type AppNode, type AppNoteNode, type CanvasBackground, type Diagram, type EdgeLabelMode, type EdgeMarkerStyle } from "@/lib/types";
import { useStore } from "@/store/store";
import { redo, undo } from "@/store/history";
import { useUiStore } from "@/store/uiStore";
import { showSuccess } from "@/utils/toast";
import { bugReportUrl, DOCS_URL, featureRequestUrl } from "@/lib/reportIssue";
import {
  ArrowLeft,
  ArrowRightLeft,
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
  Link2,
  List,
  Lock,
  Map as MapIcon,
  Maximize,
  Monitor,
  Moon,
  Move,
  Eraser,
  Pen,
  Waypoints,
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
import { availableLocales, browserLocale, i18n, languagePreference, setLanguage } from "@/i18n";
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

/** Option titles are translation keys (`commands` namespace), translated when the commands are built. */
const EDGE_LABEL_OPTIONS: readonly { value: EdgeLabelMode; labelKey: CommandsKey }[] = [
  { value: "off", labelKey: "items.edgeLabels.off" },
  { value: "cardinality", labelKey: "items.edgeLabels.cardinality" },
  { value: "name", labelKey: "items.edgeLabels.name" },
  { value: "columns", labelKey: "items.edgeLabels.columns" },
];

const BACKGROUND_OPTIONS: readonly { value: CanvasBackground; labelKey: CommandsKey }[] = [
  { value: "grid", labelKey: "items.background.grid" },
  { value: "dots", labelKey: "items.background.dots" },
  { value: "lines", labelKey: "items.background.lines" },
  { value: "cross", labelKey: "items.background.cross" },
  { value: "none", labelKey: "items.background.none" },
];

const MARKER_OPTIONS: readonly { value: EdgeMarkerStyle; labelKey: CommandsKey }[] = [
  { value: "chips", labelKey: "items.markers.chips" },
  { value: "crowsfoot", labelKey: "items.markers.crowsfoot" },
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
    showSuccess(i18n.t("commands:toast.copied", { count: selected.length }));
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
  const { t } = useTranslation(["commands", "common"]);

  return useMemo(() => {
    const store = useStore.getState;
    const send = useUiStore.getState().sendRequest;
    const update = (patch: Parameters<ReturnType<typeof store>["updateSettings"]>[0]) => store().updateSettings(patch);
    const { view, diagram, rfInstance, open } = deps;
    const commands: AppCommand[] = [];
    const add = (command: AppCommand) => commands.push(command);
    // A command titled from a translation key. Its English title is added to the keywords, so
    // searching in English still finds it in any language.
    // (The typed `t` can't take a union of keys with options, so both are narrowed to this shape.)
    type Translate = (key: CommandsKey, values?: Record<string, string>) => string;
    const translate = t as unknown as Translate;
    const english = i18n.getFixedT("en", "commands") as unknown as Translate;
    const addT = ({ labelKey, values, ...command }: Omit<AppCommand, "title"> & { labelKey: CommandsKey; values?: Record<string, string> }) => {
      const title = translate(labelKey, values);
      const englishTitle = english(labelKey, values);
      add({ ...command, title, ...(englishTitle !== title ? { keywords: `${command.keywords ?? ""} ${englishTitle}`.trim() } : {}) });
    };

    // ---- Both views
    addT({ id: "app.saveData", labelKey: "items.saveData", group: "Diagram", icon: HardDriveDownload, keywords: "export backup json download", run: () => void exportDbToJson() });
    for (const option of [
      { value: "light", labelKey: "items.theme.light", icon: Sun },
      { value: "dark", labelKey: "items.theme.dark", icon: Moon },
      { value: "system", labelKey: "items.theme.system", icon: Monitor },
    ] as const) {
      addT({ id: `view.theme.${option.value}`, labelKey: option.labelKey, group: "View", icon: option.icon, keywords: "appearance mode color", checked: theme === option.value, keepOpen: true, run: () => setTheme(option.value) });
    }
    // Each language under its own name, with the English name searchable too.
    const preference = languagePreference();
    add({ id: "view.language.auto", title: t("common:language.commandMatchBrowser", { language: localeInfo(browserLocale()).nativeName }), group: "View", icon: Languages, keywords: "language locale translate translation", checked: preference === "auto", keepOpen: true, run: () => void setLanguage("auto") });
    for (const code of availableLocales()) {
      const info = localeInfo(code);
      add({ id: `view.language.${code}`, title: t("common:language.command", { language: info.nativeName }), group: "View", icon: Languages, keywords: `language locale translate translation ${info.name} ${code}`, checked: preference === code, keepOpen: true, run: () => void setLanguage(code) });
    }
    addT({ id: "app.preferences", labelKey: "items.preferences", group: "Settings", icon: SlidersHorizontal, shortcut: "app.preferences", keywords: "settings options configure", run: () => useUiStore.getState().setPreferencesOpen(true) });
    addT({ id: "help.shortcuts", labelKey: "items.shortcuts", group: "Help", icon: Keyboard, shortcut: "help.shortcuts", keywords: "keys hotkeys", run: open.shortcuts });
    addT({ id: "app.openExample", labelKey: "items.openExample", group: "Diagram", icon: Sparkles, keywords: "sample demo template try", run: () => useUiStore.getState().setExamplesOpen(true) });
    addT({ id: "help.reportProblem", labelKey: "items.reportProblem", group: "Help", icon: Bug, keywords: "bug issue feedback github", run: () => window.open(bugReportUrl(), "_blank", "noopener,noreferrer") });
    addT({ id: "help.suggestFeature", labelKey: "items.suggestFeature", group: "Help", icon: Lightbulb, keywords: "idea request feedback github", run: () => window.open(featureRequestUrl(), "_blank", "noopener,noreferrer") });
    addT({ id: "help.announcements", labelKey: "items.announcements", group: "Help", icon: Megaphone, keywords: "news updates desktop", run: () => useUiStore.getState().setAnnouncementsOpen(true) });
    addT({ id: "help.center", labelKey: "items.helpCenter", group: "Help", icon: HelpCircle, keywords: "docs guide", run: open.helpCenter });
    addT({ id: "help.documentation", labelKey: "items.documentation", group: "Help", icon: BookOpen, keywords: "docs guides manual website how to", run: () => window.open(DOCS_URL, "_blank", "noopener,noreferrer") });
    addT({ id: "help.whatsNew", labelKey: "items.whatsNew", group: "Help", icon: Sparkles, keywords: "changelog release notes", run: open.whatsNew });
    addT({ id: "help.tour", labelKey: "items.tour", group: "Help", icon: BookOpen, keywords: "onboarding guide", run: open.tour });
    addT({ id: "help.update", labelKey: "items.checkForUpdates", group: "Help", icon: RefreshCw, keywords: "version upgrade", run: open.checkForUpdate });
    if (!deps.isInstalled) addT({ id: "help.install", labelKey: "items.install", group: "Help", icon: Download, keywords: "pwa offline desktop", run: deps.onInstallAppRequest });
    addT({ id: "help.about", labelKey: "items.about", group: "Help", icon: Info, keywords: "version", run: open.about });

    // ---- Gallery
    if (view === "gallery") {
      addT({ id: "gallery.create", labelKey: "items.newDiagram", group: "Gallery", icon: Plus, keywords: "create blank", run: () => send("gallery.createDiagram") });
      addT({ id: "gallery.import", labelKey: "items.importDiagram", group: "Gallery", icon: FileInput, keywords: "sql dbml json mongodb upload", run: () => send("gallery.importDiagram") });
      addT({ id: "gallery.loadSave", labelKey: "items.loadSave", group: "Gallery", icon: FolderOpen, keywords: "restore backup", run: () => send("gallery.loadSave") });
      addT({ id: "gallery.diagrams", labelKey: "items.showDiagrams", group: "Gallery", icon: LayoutGrid, run: () => send("gallery.showDiagrams") });
      addT({ id: "gallery.trash", labelKey: "items.showTrash", group: "Gallery", icon: Trash2, keywords: "deleted restore", run: () => send("gallery.showTrash") });
      addT({ id: "gallery.grid", labelKey: "items.gridView", group: "Gallery", icon: Grid2x2, run: () => send("gallery.gridView") });
      addT({ id: "gallery.list", labelKey: "items.listView", group: "Gallery", icon: List, run: () => send("gallery.listView") });
      addT({ id: "gallery.sortName", labelKey: "items.sortByName", group: "Gallery", icon: ArrowDownAZ, run: () => send("gallery.sortByName") });
      addT({ id: "gallery.sortModified", labelKey: "items.sortByModified", group: "Gallery", icon: Clock, run: () => send("gallery.sortByModified") });
    }

    // ---- Diagrams to open (gallery) or switch to (editor)
    // Most recently edited first: only the first few are listed until the search narrows them.
    const byRecent = [...diagrams].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    for (const other of byRecent) {
      if (other.deletedAt || other.id === undefined || other.id === diagram?.id) continue;
      const id = other.id;
      addT({
        id: `diagram.open.${id}`,
        labelKey: view === "gallery" ? "items.openDiagram" : "items.switchDiagram",
        values: { name: other.name },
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
    const lockReason = locked ? t("disabled.locked") : null;
    const viewReason = rfInstance ? null : t("disabled.canvasLoading");

    addT({ id: "nav.gallery", labelKey: "items.backToGallery", group: "Navigate", icon: ArrowLeft, keywords: "home close diagram", run: () => store().setSelectedDiagramId(null) });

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

    addT({ id: "create.table", labelKey: dialect.entityNoun === "table" ? "items.addTable" : "items.addCollection", group: "Create", icon: Table2, shortcut: "create.table", keywords: "new table collection", disabledReason: lockReason, run: open.addTable });
    if (dialect.manualRelationships) {
      addT({ id: "create.relationship", labelKey: "items.addRelationship", group: "Create", icon: Link2, keywords: "foreign key fk edge", disabledReason: lockReason, run: () => store().setIsRelationshipDialogOpen(true) });
    }
    addT({ id: "create.drawing", labelKey: "items.draw", group: "Create", icon: Pen, keywords: "pen pencil sketch ink freehand annotate", disabledReason: lockReason, run: () => send("editor.draw") });
    addT({ id: "create.erase", labelKey: "items.eraseDrawing", group: "Create", icon: Eraser, keywords: "eraser rubber remove ink drawing", disabledReason: lockReason, run: () => send("editor.erase") });
    addT({ id: "create.note", labelKey: "items.addNote", group: "Create", icon: StickyNote, keywords: "comment sticky", disabledReason: lockReason, run: open.addNote });
    addT({ id: "create.zone", labelKey: "items.addZone", group: "Create", icon: SquareDashed, keywords: "group area", disabledReason: lockReason, run: open.addZone });
    addT({ id: "ai.open", labelKey: "items.askAssistant", group: "Create", icon: Bot, shortcut: "ai.open", keywords: "ai chat llm generate", run: () => store().setAiChatPanelOpen(true) });

    addT({ id: "edit.undo", labelKey: "items.undo", group: "Edit", icon: Undo2, shortcut: "edit.undo", keywords: `restore revert back delete ${entityLower}`, disabledReason: lockReason, run: () => undo() });
    addT({ id: "edit.redo", labelKey: "items.redo", group: "Edit", icon: Redo2, shortcut: "edit.redo", keywords: "again forward", disabledReason: lockReason, run: () => redo() });
    addT({ id: "edit.redoAlt", labelKey: "items.redo", group: "Edit", icon: Redo2, shortcut: "edit.redoAlt", hidden: true, disabledReason: lockReason, run: () => redo() });
    addT({ id: "edit.copy", labelKey: "items.copySelection", group: "Edit", icon: Copy, shortcut: "edit.copy", run: () => copySelection(rfInstance) });
    addT({
      id: "edit.paste",
      labelKey: "items.paste",
      group: "Edit",
      icon: ClipboardPaste,
      shortcut: "edit.paste",
      disabledReason: lockReason ?? (clipboardCount === 0 ? t("disabled.nothingCopied") : null),
      run: () => pasteAtCursor(rfInstance),
    });

    addT({ id: "diagram.export", labelKey: "items.exportDiagram", group: "Diagram", icon: Download, shortcut: "diagram.export", keywords: "sql dbml json svg png mermaid mongosh", run: open.export });
    if (dialect.frameworkCodegen) {
      addT({ id: "diagram.codegen", labelKey: "items.generateCode", group: "Diagram", icon: Code2, keywords: "laravel doctrine typeorm drizzle django gorm models migrations", run: open.generateCode });
    }
    if (conversionTargets(diagram.dbType).length > 0) {
      addT({ id: "diagram.convert", labelKey: "items.convertDatabase", group: "Diagram", icon: ArrowRightLeft, keywords: "migrate mysql postgres postgresql sqlite sql server mssql mongodb firestore firebase nosql copy", run: () => send("editor.convertDatabase") });
    }
    addT({ id: "diagram.rename", labelKey: "items.renameDiagram", group: "Diagram", icon: Pencil, keywords: "name title", run: () => send("editor.renameDiagram") });
    addT({ id: "diagram.createCheckpoint", labelKey: "items.createCheckpoint", group: "Diagram", icon: Save, shortcut: "diagram.createCheckpoint", keywords: "save snapshot version", run: () => send("editor.createCheckpoint") });
    addT({ id: "diagram.checkpoints", labelKey: "items.viewCheckpoints", group: "Diagram", icon: History, keywords: "history restore snapshot", run: () => send("editor.checkpointHistory") });
    addT({ id: "diagram.toggleLock", labelKey: locked ? "items.unlockDiagram" : "items.lockDiagram", group: "Diagram", icon: locked ? Unlock : Lock, shortcut: "diagram.toggleLock", keywords: "read only protect", run: () => store().toggleLock() });
    addT({ id: "diagram.reorganize", labelKey: entity === "Table" ? "items.reorganizeTables" : "items.reorganizeCollections", group: "Diagram", icon: Wand2, keywords: "auto layout arrange", disabledReason: lockReason, run: () => send("editor.reorganize") });
    addT({ id: "diagram.trash", labelKey: "items.trashDiagram", group: "Diagram", icon: Trash2, keywords: "delete remove", disabledReason: lockReason, run: () => send("editor.deleteDiagram") });

    addT({
      id: "view.toggleSidebar",
      labelKey: "items.toggleSidebar",
      group: "View",
      icon: PanelLeft,
      shortcut: "view.toggleSidebar",
      keywords: "panel hide show",
      run: () => (deps.isMobile ? deps.setIsSidebarOpen(!deps.isSidebarOpen) : deps.handleOpenSidebar()),
    });
    addT({ id: "view.fit", labelKey: "items.fitView", group: "View", icon: Maximize, shortcut: "view.fit", keywords: "zoom reset whole diagram", disabledReason: viewReason, run: () => rfInstance?.fitView({ duration: 200 }) });
    addT({ id: "view.zoomIn", labelKey: "items.zoomIn", group: "View", icon: ZoomIn, shortcut: "view.zoomIn", disabledReason: viewReason, run: () => rfInstance?.zoomIn({ duration: 200 }) });
    addT({ id: "view.zoomOut", labelKey: "items.zoomOut", group: "View", icon: ZoomOut, shortcut: "view.zoomOut", disabledReason: viewReason, run: () => rfInstance?.zoomOut({ duration: 200 }) });
    const toggle = (id: string, labelKey: CommandsKey, icon: LucideIcon, key: keyof typeof settings, keywords?: string, shortcut?: ShortcutId) => {
      const on = Boolean(settings[key]);
      addT({
        id,
        labelKey,
        group: id.startsWith("settings.") ? "Settings" : "View",
        icon,
        checked: on,
        keepOpen: true,
        ...(keywords ? { keywords } : {}),
        ...(shortcut ? { shortcut } : {}),
        run: () => update({ [key]: !on }),
      });
    };
    toggle("view.toggleMinimap", "items.minimap", MapIcon, "showMinimap", "overview map", "view.toggleMinimap");
    toggle("view.snapToGrid", "items.snapToGrid", Grid2x2, "snapToGrid", "align");
    toggle("view.routeAroundTables", entity === "Table" ? "items.routeAroundTables" : "items.routeAroundCollections", Waypoints, "routeAroundTables", "relationship line route avoid overlap");
    toggle("view.spaceParallelLines", "items.spaceParallelLines", Waypoints, "spaceParallelLines", "relationship line gap apart overlap");
    toggle("view.freePanning", "items.freePanning", Move, "enableFreePanning", "drag pan scroll");
    toggle("view.rendererStats", "items.rendererStats", Gauge, "showRendererStats", "fps performance debug");
    toggle("view.focusTable", "items.focusTable", Boxes, "focusTableDuringSelection", "zoom center");
    toggle("view.focusRelationship", "items.focusRelationship", Link2, "focusRelDuringSelection", "zoom center");
    for (const option of EDGE_LABEL_OPTIONS) {
      addT({ id: `view.edgeLabels.${option.value}`, labelKey: option.labelKey, group: "View", icon: Tag, keywords: "relationship label cardinality", checked: settings.edgeLabels === option.value, keepOpen: true, run: () => update({ edgeLabels: option.value }) });
    }
    for (const option of BACKGROUND_OPTIONS) {
      addT({ id: `view.background.${option.value}`, labelKey: option.labelKey, group: "View", icon: Grid2x2, keywords: "grid dots lines pattern", checked: settings.canvasBackground === option.value, keepOpen: true, run: () => update({ canvasBackground: option.value }) });
    }
    for (const option of MARKER_OPTIONS) {
      addT({ id: `view.markers.${option.value}`, labelKey: option.labelKey, group: "View", icon: Link2, keywords: "cardinality crows foot notation erd", checked: settings.edgeMarkers === option.value, keepOpen: true, run: () => update({ edgeMarkers: option.value }) });
    }

    toggle("settings.exportFk", "items.exportForeignKeys", Settings, "exportForeignKeyConstraint", "sql export fk");
    toggle("settings.overlap", "items.tableOverlap", Settings, "allowTableOverlapDuringCreation", "placement");
    toggle("settings.rememberPosition", "items.rememberPosition", Settings, "rememberLastPosition", "viewport zoom");
    addT({
      id: "settings.autoCheckpoints",
      labelKey: "items.autoCheckpoints",
      group: "Settings",
      icon: History,
      keywords: "snapshot backup",
      checked: settings.checkpoints.enabled,
      keepOpen: true,
      run: () => update({ checkpoints: { ...settings.checkpoints, enabled: !settings.checkpoints.enabled } }),
    });
    addT({ id: "settings.checkpoints", labelKey: "items.checkpointSettings", group: "Settings", icon: Settings, keywords: "interval retention", run: () => send("editor.checkpointSettings") });

    return commands;
  }, [deps, settings, diagrams, clipboardCount, theme, setTheme, paletteOpen, t]);
}
