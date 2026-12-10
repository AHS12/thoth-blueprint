import { diagramTypeLabel } from "@/lib/db-types";
import { CommandPaletteButton } from "./command-palette/CommandPaletteButton";
import { getDialect } from "@/lib/dialects";
import { diagramEdges } from "@/lib/document/references";
import { type DiagramCheckpoint } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useStore } from "@/store/store";
import { useUiStore } from "@/store/uiStore";
import { useCheckpointsVersion } from "@/store/saveStatus";
import { DiagramNameEditor, LockedChip, SaveStatusLabel } from "./EditorHeaderStatus";
import { useFormat } from "@/i18n/hooks";
import {
  FileCode2,
  GitCommitHorizontal,
  History,
  KeyRound,
  Plus,
  Table,
} from "lucide-react";
import React, { Suspense, lazy, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PanelLoader } from "./LoadingSpinner";
import EditorMenubar from "./EditorMenubar";
import { DatabaseTypeIcon } from "./icons/DatabaseTypeIcon";
import IndexesTab from "./IndexesTab";
import RelationshipsTab from "./RelationshipsTab";
import TablesTab from "./TablesTab";
import { Button } from "./ui/button";

// The DBML editor (CodeMirror and the DBML parser) loads the first time the tab opens.
const DbmlTab = lazy(() => import("./DbmlTab"));

interface EditorSidebarProps {
  onAddElement: () => void;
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

/**
 * Every tab stays mounted (so filters and scroll positions survive switching), but a
 * hidden tab skips re-rendering: with thousands of tables each edit would otherwise
 * re-render all of them. It catches up with the latest props when it is shown again.
 */
const RenderWhenVisible = React.memo(
  ({ children }: { visible: boolean; children: React.ReactNode }) => <>{children}</>,
  (prev, next) => !prev.visible && !next.visible,
);

export default function EditorSidebar({
  onAddElement,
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
}: EditorSidebarProps) {
  const { formatRelativeTime } = useFormat();
  const { t } = useTranslation("editor");
  type SidebarTabKey = "tables" | "relationships" | "indexes" | "dbml";

  const selectedDiagramId = useStore((state) => state.selectedDiagramId);
  const diagramsMap = useStore((state) => state.diagramsMap);
  const selectedNodeId = useStore((state) => state.selectedNodeId);
  const selectedEdgeId = useStore((state) => state.selectedEdgeId);
  const requestTableFocus = useStore((state) => state.requestTableFocus);
  const listCheckpoints = useStore((state) => state.listCheckpoints);
  const editorSidebarNavigateToken = useStore(
    (state) => state.editorSidebarNavigateToken,
  );
  const editorSidebarNavigateTargetTab = useStore(
    (state) => state.editorSidebarNavigateTargetTab,
  );
  const clearEditorSidebarNavigateTarget = useStore(
    (state) => state.clearEditorSidebarNavigateTarget,
  );

  const diagram = useMemo(() =>
    diagramsMap.get(selectedDiagramId || 0),
    [diagramsMap, selectedDiagramId]
  );

  const [currentTab, setCurrentTab] = useState<SidebarTabKey>(() => {
    // Set initial tab based on what's selected
    if (selectedEdgeId) return "relationships";
    if (selectedNodeId) return "tables";
    return "tables";
  });
  const [checkpoints, setCheckpoints] = useState<DiagramCheckpoint[]>([]);
  const [isDbmlDirty, setIsDbmlDirty] = useState(false);
  const [hasOpenedDbmlTab, setHasOpenedDbmlTab] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(0);
  const [focusIndexTarget, setFocusIndexTarget] = useState<{
    tableId: string;
    indexId?: string;
  } | null>(null);
  const sidebarContainerRef = useRef<HTMLDivElement | null>(null);
  const manualTabOverrideRef = useRef(false);
  const previousSelectedNodeIdRef = useRef<string | null>(selectedNodeId);
  const previousSelectedEdgeIdRef = useRef<string | null>(selectedEdgeId);

  const nodes = useMemo(
    () =>
      (diagram?.data.nodes ?? [])
        .filter((n) => !n.data.isDeleted)
        .sort(
          (a, b) => (a.data.order ?? Infinity) - (b.data.order ?? Infinity)
        ),
    [diagram?.data.nodes]
  );

  // Not on viewport saves: MongoDB derives a new edge for every reference each time.
  const edges = useMemo(
    () => diagramEdges(diagram),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [diagram?.dbType, diagram?.data.nodes, diagram?.data.edges],
  );
  const isLocked = useMemo(() => diagram?.data.isLocked ?? false, [diagram?.data.isLocked]);
  const indexCount = useMemo(
    () =>
      nodes.reduce(
        (count, node) =>
          count +
          (node.data.indices?.length ?? 0) +
          (node.data.columns.some((column) => column.pk) ? 1 : 0),
        0,
      ),
    [nodes],
  );

  const refreshCheckpoints = React.useCallback(async () => {
    if (!diagram?.id) {
      setCheckpoints([]);
      return;
    }

    try {
      const list = await listCheckpoints(diagram.id);
      setCheckpoints(list);
    } catch (error) {
      console.error("Failed to load checkpoints:", error);
    }
  }, [diagram?.id, listCheckpoints]);

  // One Checkpoint History dialog for the editor: the menubar owns it.
  const openCheckpointBrowser = React.useCallback(() => {
    useUiStore.getState().sendRequest("editor.checkpointHistory");
  }, []);

  // Auto-switch tabs based on selection
  const handleTabChange = (value: SidebarTabKey) => {
    manualTabOverrideRef.current = true;
    setCurrentTab(value);
    if (value === "dbml") {
      setHasOpenedDbmlTab(true);
    }
  };

  const handleIndexFocus = (tableId: string, indexId?: string) => {
    manualTabOverrideRef.current = true;
    setFocusIndexTarget(indexId ? { tableId, indexId } : null);
    requestTableFocus(tableId);
    setCurrentTab("tables");
  };

  const handleFocusIndexHandled = React.useCallback(
    () => setFocusIndexTarget(null),
    [],
  );

  React.useEffect(() => {
    if (!editorSidebarNavigateTargetTab) return;
    manualTabOverrideRef.current = true;
    setCurrentTab(editorSidebarNavigateTargetTab);
    if (editorSidebarNavigateTargetTab === "dbml") {
      setHasOpenedDbmlTab(true);
    }
    clearEditorSidebarNavigateTarget();
  }, [
    editorSidebarNavigateToken,
    editorSidebarNavigateTargetTab,
    clearEditorSidebarNavigateTarget,
  ]);

  type SidebarTabItem = {
    key: SidebarTabKey;
    label: string;
    count?: number;
    icon: React.ReactNode;
  };
  const isCollection = getDialect(diagram?.dbType).entityNoun === "collection";
  const hasRelationships = getDialect(diagram?.dbType).manualRelationships;
  const tabItems = ([
      {
        key: "tables",
        label: isCollection ? t("sidebar.tabs.collections") : t("sidebar.tabs.tables"),
        count: nodes.length,
        icon: <Table className="h-4 w-4" />,
      },
      {
        key: "relationships",
        label: hasRelationships ? t("sidebar.tabs.relations") : t("sidebar.tabs.references"),
        count: edges.length,
        icon: <GitCommitHorizontal className="h-4 w-4" />,
      },
      {
        key: "indexes",
        label: t("sidebar.tabs.indexes"),
        count: indexCount,
        icon: <KeyRound className="h-4 w-4" />,
      },
      {
        key: "dbml",
        label: "DBML",
        icon: <FileCode2 className="h-4 w-4" />,
      },
    ] satisfies SidebarTabItem[]).filter((tab: SidebarTabItem) => tab.key !== "dbml" || getDialect(diagram?.dbType).exportFormats.includes("dbml"));

  React.useEffect(() => {
    const selectionChanged =
      previousSelectedNodeIdRef.current !== selectedNodeId ||
      previousSelectedEdgeIdRef.current !== selectedEdgeId;

    if (selectionChanged) {
      manualTabOverrideRef.current = false;
      previousSelectedNodeIdRef.current = selectedNodeId;
      previousSelectedEdgeIdRef.current = selectedEdgeId;
    }

    if (manualTabOverrideRef.current) return;

    const hasSelectedRelationship =
      !!selectedEdgeId && edges.some((e) => e.id === selectedEdgeId);
    const hasSelectedTable =
      !!selectedNodeId && nodes.some((n) => n.id === selectedNodeId);

    if (hasSelectedRelationship && currentTab !== "relationships") {
      setCurrentTab("relationships");
      return;
    }

    if (hasSelectedTable && currentTab !== "tables") {
      setCurrentTab("tables");
    }
  }, [selectedNodeId, selectedEdgeId, nodes, edges, currentTab]);

  const checkpointsVersion = useCheckpointsVersion((state) => state.version);
  React.useEffect(() => {
    void refreshCheckpoints();
  }, [refreshCheckpoints, checkpointsVersion]);

  React.useEffect(() => {
    const intervalId = window.setInterval(() => {
      void refreshCheckpoints();
    }, 30_000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [refreshCheckpoints]);

  React.useEffect(() => {
    const element = sidebarContainerRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setSidebarWidth(entry.contentRect.width);
    });

    observer.observe(element);
    setSidebarWidth(element.getBoundingClientRect().width);

    return () => {
      observer.disconnect();
    };
  }, []);

  const showRowHeaderMeta = sidebarWidth >= 420;
  // Four tabs plus the add button need more room than the original three-tab layout.
  const useLongTabLabels = sidebarWidth >= 560;
  const showTabCounts = sidebarWidth >= 640;

  const sidebarScale = useStore((state) => state.settings.sidebarScale);

  if (!diagram) return null;

  return (
    <div
      ref={sidebarContainerRef}
      className="sidebar-scaled h-full w-full flex flex-col bg-card"
      style={{ '--sb-scale': sidebarScale } as React.CSSProperties}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Header (data attribute: the mobile sheet makes room here for its close button) */}
      <div data-sidebar-header="" className="flex items-center border-b ps-2 flex-shrink-0">
      <img
        src="/ThothBlueprint-icon.svg"
        alt={t("sidebar.logoAlt")}
        className="h-5 w-5 me-2 flex-shrink-0"
      />
      {/* Scrolls sideways (scrollbar hidden) when the menu names are longer than the sidebar is
          wide, as in German, so every menu stays reachable. */}
      <div className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <EditorMenubar
          onAddTable={onAddTable}
          onAddNote={onAddNote}
          onAddZone={onAddZone}
          onSetSidebarState={onSetSidebarState}
          onExport={onExport}
          onGenerateCode={onGenerateCode}
          onCheckForUpdate={onCheckForUpdate}
          onInstallAppRequest={onInstallAppRequest}
          onViewShortcuts={onViewShortcuts}
          onViewAbout={onViewAbout}
          onViewWhatsNew={onViewWhatsNew}
          onViewHelpCenter={onViewHelpCenter}
        />
      </div>
      <CommandPaletteButton compact className="mx-1" />
    </div>

    {/* Diagram Info */}
    <div className="p-2 flex-shrink-0 border-b">
      <div className={cn("px-2 flex min-w-0 gap-2", showRowHeaderMeta ? "flex-row items-center gap-3" : "flex-col")}>
        {/* min-w-0 lets a long diagram name shorten with an ellipsis instead of running past the sidebar. */}
        <div className="flex min-w-0 items-center gap-2">
          <DatabaseTypeIcon dbType={diagram.dbType} platform={diagram.data.platform} className="h-4 sm:h-5 w-auto shrink-0" />
          <div className="min-w-0 leading-tight">
            <h3 className={cn("text-base sm:text-lg font-semibold tracking-tight truncate", showRowHeaderMeta && "max-w-[16rem]")}>
              {diagram.id !== undefined ? <DiagramNameEditor id={diagram.id} name={diagram.name} /> : diagram.name}
            </h3>
            <p className="text-[11px] sm:text-xs text-muted-foreground">{diagramTypeLabel(diagram)}</p>
          </div>
        </div>
        {!showRowHeaderMeta && (
          <div className="px-2 text-[11px] text-muted-foreground">
            {t("sidebar.updated", { time: formatRelativeTime(new Date(diagram.updatedAt)) })}
          </div>
        )}
      </div>
      {isLocked && (
        <div className="mt-2 px-2">
          <LockedChip onUnlock={() => useStore.getState().toggleLock()} />
        </div>
      )}
      <div className="mt-2 px-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] sm:text-xs text-muted-foreground">
        <span className="flex items-center whitespace-nowrap"><Table className="h-3 w-3 me-1" /> {isCollection ? t("sidebar.count.collections", { count: nodes.length }) : t("sidebar.count.tables", { count: nodes.length })}</span>
        <span className="flex items-center whitespace-nowrap"><GitCommitHorizontal className="h-3 w-3 me-1" /> {hasRelationships ? t("sidebar.count.relationships", { count: edges.length }) : t("sidebar.count.references", { count: edges.length })}</span>
        <button
          type="button"
          onClick={openCheckpointBrowser}
          data-tour="editor-checkpoint-history"
          className="flex items-center whitespace-nowrap hover:text-foreground transition-colors"
        >
          <History className="h-3 w-3 me-1" /> {t("sidebar.count.checkpoints", { count: checkpoints.length })}
        </button>
        {showRowHeaderMeta && (
          <span className="whitespace-nowrap">{t("sidebar.updated", { time: formatRelativeTime(new Date(diagram.updatedAt)) })}</span>
        )}
        <SaveStatusLabel />
      </div>
    </div>

    {/* Tab Navigation */}
    <div className="flex-shrink-0 px-4 my-4">
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1 overflow-x-auto no-scrollbar">
          <div className="inline-flex h-10 min-w-max items-center rounded-md bg-muted p-1 text-muted-foreground" data-tour="editor-sidebar-tabs">
            {tabItems.map((tab) => (
              <Button
                key={tab.key}
                variant="ghost"
                size="sm"
                onClick={() => handleTabChange(tab.key)}
                title={useLongTabLabels ? undefined : tab.label}
                aria-label={useLongTabLabels ? undefined : tab.label}
                aria-pressed={currentTab === tab.key}
                className={cn(
                  "relative h-8 shrink-0 whitespace-nowrap rounded-sm px-2 lg:px-3 py-1.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
                  currentTab === tab.key
                    ? "bg-background text-foreground shadow-sm hover:bg-background"
                    : "hover:bg-muted-foreground/10"
                )}
              >
                <span className={useLongTabLabels || currentTab === tab.key ? "me-2" : undefined}>{tab.icon}</span>
                {/* Narrow sidebars name only the open tab; the others are icons with a tooltip, not "Tbls". */}
                {(useLongTabLabels || currentTab === tab.key) && <span>{tab.label}</span>}
                {showTabCounts && typeof tab.count === "number" && <span>&nbsp;({tab.count})</span>}
                {tab.key === "dbml" && isDbmlDirty && (
                  <span className="ms-2 h-2 w-2 rounded-full bg-amber-500" aria-label={t("sidebar.dbmlUnsaved")} />
                )}
              </Button>
            ))}
          </div>
        </div>
        <Button
          variant="outline"
          size="icon"
          className="shrink-0"
          onClick={onAddElement}
          disabled={isLocked}
          data-tour="editor-add-element"
        >
          <Plus className="h-4 w-4" />
          <span className="sr-only">{t("sidebar.addElement")}</span>
        </Button>
      </div>
    </div>

    {/* Tab Content - Only render active tab */}
    <div className="flex-1 min-h-0 overflow-hidden">
      <div className={cn("h-full", currentTab !== "tables" && "hidden")}>
        <RenderWhenVisible visible={currentTab === "tables"}><TablesTab
          nodes={nodes}
          isLocked={isLocked}
          entityNoun={`${getDialect(diagram?.dbType).entityNoun}s`}
          subcollections={!!getDialect(diagram?.dbType).document?.subcollections}
          focusIndexTarget={focusIndexTarget}
          onFocusIndexHandled={handleFocusIndexHandled}
        /></RenderWhenVisible>
      </div>
      <div className={cn("h-full", currentTab !== "relationships" && "hidden")}>
        <RenderWhenVisible visible={currentTab === "relationships"}><RelationshipsTab
          nodes={nodes}
          edges={edges}
          isLocked={isLocked}
          noun={getDialect(diagram?.dbType).manualRelationships ? "relationships" : "references"}
          /></RenderWhenVisible>
        </div>
        <div className={cn("h-full", currentTab !== "indexes" && "hidden")}>
          <RenderWhenVisible visible={currentTab === "indexes"}><IndexesTab
            nodes={nodes}
            isLocked={isLocked}
            onFocusIndex={handleIndexFocus}
          /></RenderWhenVisible>
        </div>
        <div className={cn("h-full", currentTab !== "dbml" && "hidden")}>
        {hasOpenedDbmlTab && (
          <Suspense fallback={<PanelLoader message={t("sidebar.loadingDbml")} />}>
            <DbmlTab
              diagram={diagram}
              isLocked={isLocked}
              onDirtyChange={setIsDbmlDirty}
            />
          </Suspense>
        )}
      </div>
    </div>
  </div>
  );
}
