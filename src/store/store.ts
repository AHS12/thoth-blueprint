import { diagramEdges, remapReferences } from "@/lib/document/references";
import { diagramSubcollectionEdges, remapParentCollection, subcollectionDescendants } from "@/lib/document/subcollections";
import { getDialect } from "@/lib/dialects";
import {
  CHECKPOINT_GLOBAL_COUNTER_KEY,
  CHECKPOINT_MIGRATION_STATUS_KEY,
  CHECKPOINT_MIGRATION_VERSION_KEY,
  DEFAULT_SETTINGS,
} from "@/lib/constants";
import { db } from "@/lib/db";
import { organizeTablesByRelationshipsWithZones } from "@/lib/layout-algorithms";
import {
  Settings,
  type AppDrawingNode,
  type AppEdge,
  type AppNode,
  type AppNoteNode,
  type AppZoneNode,
  type CheckpointType,
  type CombinedNode,
  type DatabaseType,
  type Diagram,
  type DiagramCheckpoint,
  type AiSettings,
} from "@/lib/types";
import { aiPatchSchema } from "@/lib/ai/diagramPatchSchema";
import type { AiOperation } from "@/lib/ai/diagramPatchSchema";
import { simulateAiPatch } from "@/lib/ai/simulateAiPatch";
import { hasRoute, withoutRoute } from "@/lib/edgeBends";
import { findExistingRelationship } from "@/lib/utils";
import {
  applyEdgeChanges,
  applyNodeChanges,
  type EdgeChange,
  type NodeChange,
} from "thoth-flow";
import debounce from "lodash/debounce";
import { markCheckpointsChanged, markSaved, markSaveFailed, markSaving } from "./saveStatus";
import { installHistory } from "./history";
import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import { shallow } from "zustand/shallow";

/** Canvas-only render hints must never reach the persisted diagram. */
function stripRenderHints(node: AppNode): AppNode {
  if (!node.data.renderHints) return node;
  const { renderHints: _canvasOnly, ...data } = node.data;
  return { ...node, data: data as AppNode["data"] };
}

export interface StoreState {
  diagrams: Diagram[];
  diagramsMap: Map<number, Diagram>;
  selectedDiagramId: number | null;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  /** Incremented for one-shot table focus requests from navigation actions. */
  tableFocusRequestToken: number;
  tableFocusRequestNodeId: string | null;
  /** Bumped to switch the editor sidebar tab (does not open or expand the sidebar). */
  editorSidebarNavigateToken: number;
  /** Sidebar tab to show when `editorSidebarNavigateToken` changes; cleared after consumption. */
  editorSidebarNavigateTargetTab:
    | "tables"
    | "relationships"
    | "dbml"
    | null;
  /** Table node ids pinned from "Chat with AI" (additive); drives scope chips and diagram JSON. */
  aiChatPinnedTableIds: string[];
  /** Floating schema assistant panel over the diagram canvas. */
  aiChatPanelOpen: boolean;
  settings: Settings;
  isLoading: boolean;
  clipboard: (CombinedNode)[] | null;
  lastCursorPosition: { x: number; y: number } | null;
  isRelationshipDialogOpen: boolean;
  loadInitialData: () => Promise<void>;
  setSelectedDiagramId: (id: number | null) => void;
  setSelectedNodeId: (id: string | null) => void;
  setSelectedEdgeId: (id: string | null) => void;
  requestTableFocus: (nodeId: string) => void;
  focusAiChatForTableNode: (tableId: string) => void;
  setAiChatPanelOpen: (open: boolean) => void;
  clearEditorSidebarNavigateTarget: () => void;
  clearAiChatPinnedTables: () => void;
  removeAiChatPinnedTable: (tableId: string) => void;
  setAiChatPinnedTableIds: (ids: string[]) => void;
  setLastCursorPosition: (position: { x: number; y: number } | null) => void;
  updateSettings: (
    settings: Omit<Partial<Settings>, "ai" | "checkpoints"> & {
      ai?: Partial<AiSettings>;
      checkpoints?: Partial<Settings["checkpoints"]>;
    },
  ) => void;
  createDiagram: (
    diagram: Omit<Diagram, "id" | "createdAt" | "updatedAt">,
  ) => Promise<void>;
  /**
   * Adds a diagram. It is opened unless `open` is false (an import that finished in the background
   * must not pull the user out of what they're doing). Resolves to the new diagram's id.
   */
  importDiagram: (
    diagramData: {
      name: string;
      dbType: DatabaseType;
      data: Diagram["data"];
    },
    options?: { open?: boolean },
  ) => Promise<number>;
  renameDiagram: (id: number, name: string) => void;
  duplicateDiagram: (id: number) => Promise<void>;
  moveDiagramToTrash: (id: number) => void;
  restoreDiagram: (id: number) => void;
  permanentlyDeleteDiagram: (id: number) => void;
  updateCurrentDiagramData: (data: Partial<Diagram["data"]>) => void;
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  addEdge: (edge: AppEdge) => void;
  updateNode: (node: CombinedNode) => void;
  deleteNodes: (nodeIds: string[]) => void;
  updateEdge: (edge: AppEdge) => void;
  deleteEdge: (edgeId: string) => void;
  addNode: (node: CombinedNode) => void;
  applyAiDiagramOperations: (
    raw: unknown,
  ) =>
    | { ok: true; summary?: string }
    | {
        ok: false;
        error: string;
        stage: "precondition" | "schema" | "simulation";
        operationIndex?: number;
        operation?: AiOperation;
        appliedOperations?: number;
      };
  undoDelete: () => void;
  batchUpdateNodes: (nodes: (CombinedNode)[]) => void;
  copyNodes: (nodes: (CombinedNode)[]) => void;
  pasteNodes: (position: { x: number; y: number }) => void;
  setIsRelationshipDialogOpen: (value: boolean) => void;
  reorganizeTables: () => void;
  toggleLock: () => void;
  createCheckpoint: (
    type?: CheckpointType,
    triggerReason?: string,
    label?: string,
  ) => Promise<DiagramCheckpoint | null>;
  listCheckpoints: (diagramId?: number) => Promise<DiagramCheckpoint[]>;
  restoreCheckpoint: (checkpointId: number) => Promise<boolean>;
  runCheckpointMigration: () => Promise<{
    migratedCount: number;
    skipped: boolean;
  }>;
  runAutomaticCheckpointTick: () => Promise<void>;
}

export const TABLE_SOFT_DELETE_LIMIT = 10;

// Helper function to create diagrams map from array
function createDiagramsMap(diagrams: Diagram[]): Map<number, Diagram> {
  return new Map(diagrams.map((diagram) => [diagram.id!, diagram]));
}

// Helper function to get diagram by ID with O(1) lookup
function getDiagramById(
  diagramsMap: Map<number, Diagram>,
  id: number | null,
): Diagram | undefined {
  return id ? diagramsMap.get(id) : undefined;
}

// Helper function to update diagrams and maintain map consistency
function updateDiagramsWithMap(
  diagrams: Diagram[],
  updater: (diagrams: Diagram[]) => Diagram[],
): { diagrams: Diagram[]; diagramsMap: Map<number, Diagram> } {
  const updatedDiagrams = updater(diagrams);
  return {
    diagrams: updatedDiagrams,
    diagramsMap: createDiagramsMap(updatedDiagrams),
  };
}

function sanitizeCheckpointSettings(settings: Settings): Settings {
  const intervalMinutes = Math.max(
    5,
    Math.min(240, Math.round(settings.checkpoints.intervalMinutes || 5)),
  );
  const retentionHours = Math.max(
    1,
    Math.min(40, Math.round(settings.checkpoints.retentionHours || 1)),
  );
  const maxCountPerDiagram = Math.max(
    1,
    Math.min(100, Math.round(settings.checkpoints.maxCountPerDiagram || 1)),
  );

  return {
    ...settings,
    checkpoints: {
      ...settings.checkpoints,
      intervalMinutes,
      retentionHours,
      maxCountPerDiagram,
    },
  };
}

function createRuntimeSafeNodeId(prefix: string, index: number): string {
  return `${prefix}-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 10)}`;
}

function hasSameNodeContentExcludingPosition(
  currentNode: CombinedNode,
  previousNode: CombinedNode,
): boolean {
  return (
    currentNode.id === previousNode.id &&
    currentNode.type === previousNode.type &&
    currentNode.data === previousNode.data &&
    currentNode.width === previousNode.width &&
    currentNode.height === previousNode.height &&
    currentNode.parentId === previousNode.parentId &&
    currentNode.sourcePosition === previousNode.sourcePosition &&
    currentNode.targetPosition === previousNode.targetPosition &&
    currentNode.style === previousNode.style &&
    currentNode.className === previousNode.className &&
    currentNode.hidden === previousNode.hidden &&
    currentNode.selected === previousNode.selected &&
    currentNode.dragging === previousNode.dragging &&
    currentNode.zIndex === previousNode.zIndex &&
    currentNode.draggable === previousNode.draggable &&
    currentNode.selectable === previousNode.selectable &&
    currentNode.connectable === previousNode.connectable &&
    currentNode.deletable === previousNode.deletable &&
    currentNode.dragHandle === previousNode.dragHandle &&
    currentNode.extent === previousNode.extent &&
    currentNode.expandParent === previousNode.expandParent
  );
}

let previousDiagrams: Diagram[] = [];
let previousSelectedDiagramId: number | null = null;
const checkpointStatsByDiagramId = new Map<
  number,
  { meaningfulChanges: number; lastCheckpointAt: number }
>();

const debouncedSavePositions = debounce(
  async (diagrams: Diagram[], selectedDiagramId: number | null) => {
    try {
      const diagramsMap = createDiagramsMap(diagrams);
      const previousDiagramsMap = createDiagramsMap(previousDiagrams);

      const currentDiagram = getDiagramById(diagramsMap, selectedDiagramId);
      const previousDiagram = getDiagramById(
        previousDiagramsMap,
        previousSelectedDiagramId,
      );

      if (!currentDiagram || !previousDiagram) {
        await debouncedSaveFull(diagrams, selectedDiagramId);
        return;
      }

      const onlyPositionsChanged =
        checkIfOnlyPositionsChanged(
          currentDiagram.data.nodes || [],
          previousDiagram.data.nodes || [],
        ) &&
        checkIfOnlyPositionsChanged(
          currentDiagram.data.notes || [],
          previousDiagram.data.notes || [],
        ) &&
        checkIfOnlyPositionsChanged(
          currentDiagram.data.zones || [],
          previousDiagram.data.zones || [],
        ) &&
        checkIfOnlyPositionsChanged(
          currentDiagram.data.drawings || [],
          previousDiagram.data.drawings || [],
        );

      if (onlyPositionsChanged && sameExceptPositionsAndViewport(currentDiagram, previousDiagram)) {
        // Moved nodes or a new viewport: write the diagram as it is in memory (what the full save
        // writes too). A partial update (`modify`, `update` with a key path) first reads the whole
        // record back, which for a 5,000-table diagram (about 6 MB) doubles the main-thread stall.
        const viewportChanged = currentDiagram.data.viewport !== previousDiagram.data.viewport;
        if ((viewportChanged || hasMovedNodes(currentDiagram, previousDiagram)) && currentDiagram.id !== undefined) {
          await db.diagrams.put(currentDiagram);
        }
        markSaved();
      } else {
        await debouncedSaveFull(diagrams, selectedDiagramId);
      }

      previousDiagrams = diagrams;
      previousSelectedDiagramId = selectedDiagramId;
    } catch (error) {
      console.error("Failed to save position changes to IndexedDB:", error);
      markSaveFailed();
    }
  },
  300,
);

const debouncedSaveFull = debounce(
  async (diagrams: Diagram[], selectedDiagramId: number | null) => {
    try {
      await db.transaction(
        "rw",
        db.diagrams,
        db.appState,
        db.aiChatSessions,
        async () => {
        const allDbDiagramIds = (await db.diagrams
          .toCollection()
          .primaryKeys()) as number[];
        const storeDiagramIds = diagrams
          .map((d) => d.id)
          .filter(Boolean) as number[];

        // Safety guard: do not bulk delete when store has no diagrams
        // This prevents accidental full data wipe if a save triggers before load
        if (storeDiagramIds.length > 0) {
          const idsToDelete = allDbDiagramIds.filter(
            (id) => !storeDiagramIds.includes(id),
          );
          if (idsToDelete.length > 0) {
            await db.diagrams.bulkDelete(idsToDelete);
            await db.aiChatSessions.bulkDelete(idsToDelete);
          }
        }

        if (diagrams.length > 0) {
          await db.diagrams.bulkPut(diagrams);
        }

        if (selectedDiagramId !== null) {
          await db.appState.put({
            key: "selectedDiagramId",
            value: selectedDiagramId,
          });
        } else {
          await db.appState.delete("selectedDiagramId").catch(() => {});
        }
        },
      );

      previousDiagrams = diagrams;
      previousSelectedDiagramId = selectedDiagramId;
      markSaved();
    } catch (error) {
      console.error("Failed to save state to IndexedDB:", error);
      markSaveFailed();
    }
  },
  1000,
);

/**
 * Whether two versions of the same diagram differ only in node, note, zone and drawing positions and the
 * viewport. Anything else (edges, lock, name, ...) needs a full save: the position-only path
 * writes positions and the viewport and nothing more.
 */
function sameExceptPositionsAndViewport(current: Diagram, previous: Diagram): boolean {
  if (current.id !== previous.id) return false;
  const { data: currentData, updatedAt: _currentUpdated, ...currentRest } = current;
  const { data: previousData, updatedAt: _previousUpdated, ...previousRest } = previous;
  const sameKeys = (a: Record<string, unknown>, b: Record<string, unknown>, skip: ReadonlySet<string>) => {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!skip.has(key) && a[key] !== b[key]) return false;
    }
    return true;
  };
  return (
    sameKeys(currentRest, previousRest, new Set()) &&
    sameKeys(currentData, previousData, new Set(["nodes", "notes", "zones", "drawings", "viewport"]))
  );
}

// Helper function to check if only positions changed
function checkIfOnlyPositionsChanged(
  currentNodes: CombinedNode[],
  previousNodes: CombinedNode[],
): boolean {
  if (currentNodes.length !== previousNodes.length) {
    return false;
  }
  const previousNodeMap = new Map(previousNodes.map((node) => [node.id, node]));

  for (const currentNode of currentNodes) {
    const previousNode = previousNodeMap.get(currentNode.id);

    if (!previousNode) {
      return false;
    }

    if (currentNode.type !== previousNode.type) {
      return false;
    }

    if (!hasSameNodeContentExcludingPosition(currentNode, previousNode)) {
      return false;
    }

    if (
      currentNode.position.x !== previousNode.position.x ||
      currentNode.position.y !== previousNode.position.y
    ) {
      // Position changed, continue checking
      continue;
    }
  }

  return true;
}

// Helper function to save only position changes using Dexie's modify
/** Whether any table, note, zone or drawing moved between two versions of a diagram. */
function hasMovedNodes(currentDiagram: Diagram, previousDiagram: Diagram): boolean {
  const moved = (
    current: readonly CombinedNode[] | undefined,
    previous: readonly CombinedNode[] | undefined,
  ) => {
    const before = new Map((previous ?? []).map((node) => [node.id, node.position]));
    return (current ?? []).some((node) => {
      const position = before.get(node.id);
      return position !== undefined && (position.x !== node.position.x || position.y !== node.position.y);
    });
  };
  return (
    moved(currentDiagram.data.nodes, previousDiagram.data.nodes) ||
    moved(currentDiagram.data.notes, previousDiagram.data.notes) ||
    moved(currentDiagram.data.zones, previousDiagram.data.zones) ||
    moved(currentDiagram.data.drawings, previousDiagram.data.drawings)
  );
}

// Main debounced save function that determines which strategy to use
const debouncedSave = async (
  diagrams: Diagram[],
  selectedDiagramId: number | null,
) => {
  await debouncedSavePositions(diagrams, selectedDiagramId);
};

async function runCheckpointMigrationInDb(): Promise<{
  migratedCount: number;
  skipped: boolean;
}> {
  const migrationVersion = 1;
  const statusState = await db.appState.get(CHECKPOINT_MIGRATION_STATUS_KEY);
  const versionState = await db.appState.get(CHECKPOINT_MIGRATION_VERSION_KEY);

  if (
    statusState?.value === "completed" &&
    typeof versionState?.value === "number" &&
    versionState.value >= migrationVersion
  ) {
    return { migratedCount: 0, skipped: true };
  }

  await db.appState.put({
    key: CHECKPOINT_MIGRATION_STATUS_KEY,
    value: "running",
  });

  const now = new Date();
  const diagrams = await db.diagrams.toArray();

  const existingMigrationCheckpoints = await db.checkpoints
    .where("type")
    .equals("migration")
    .toArray();
  const migratedDiagramIds = new Set(
    existingMigrationCheckpoints.map((c) => c.diagramId),
  );

  const globalCounterState = await db.appState.get(
    CHECKPOINT_GLOBAL_COUNTER_KEY,
  );
  let nextCheckpointNumber =
    typeof globalCounterState?.value === "number"
      ? globalCounterState.value
      : 0;

  const checkpointsToAdd: DiagramCheckpoint[] = [];
  for (const diagram of diagrams) {
    if (!diagram.id || migratedDiagramIds.has(diagram.id)) {
      continue;
    }

    nextCheckpointNumber += 1;
    checkpointsToAdd.push({
      diagramId: diagram.id,
      checkpointNumber: nextCheckpointNumber,
      type: "migration",
      data: structuredClone(diagram.data),
      createdAt: now,
      triggerReason: "checkpoint-migration-baseline",
    });
  }

  await db.transaction("rw", db.checkpoints, db.appState, async () => {
    if (checkpointsToAdd.length > 0) {
      await db.checkpoints.bulkAdd(checkpointsToAdd);
    }

    await db.appState.put({
      key: CHECKPOINT_GLOBAL_COUNTER_KEY,
      value: nextCheckpointNumber,
    });
    await db.appState.put({
      key: CHECKPOINT_MIGRATION_VERSION_KEY,
      value: migrationVersion,
    });
    await db.appState.put({
      key: CHECKPOINT_MIGRATION_STATUS_KEY,
      value: "completed",
    });
  });

  return { migratedCount: checkpointsToAdd.length, skipped: false };
}

async function getNextCheckpointNumber(): Promise<number> {
  const globalCounterState = await db.appState.get(
    CHECKPOINT_GLOBAL_COUNTER_KEY,
  );
  const nextNumber =
    typeof globalCounterState?.value === "number"
      ? globalCounterState.value + 1
      : 1;
  await db.appState.put({
    key: CHECKPOINT_GLOBAL_COUNTER_KEY,
    value: nextNumber,
  });
  return nextNumber;
}

async function pruneCheckpointsForDiagram(
  diagramId: number,
  retentionHours: number,
  maxCountPerDiagram: number,
): Promise<void> {
  const checkpoints = await db.checkpoints
    .where("diagramId")
    .equals(diagramId)
    .toArray();
  if (checkpoints.length === 0) {
    return;
  }

  const now = Date.now();
  const retentionMs = Math.max(1, retentionHours) * 60 * 60 * 1000;
  const byNewest = [...checkpoints].sort((a, b) => {
    const aTime = new Date(a.createdAt).getTime();
    const bTime = new Date(b.createdAt).getTime();
    return bTime - aTime;
  });

  const keepIds = new Set<number>();
  for (const checkpoint of byNewest) {
    if (!checkpoint.id) {
      continue;
    }
    const checkpointTime = new Date(checkpoint.createdAt).getTime();
    const withinRetention = now - checkpointTime <= retentionMs;
    if (withinRetention && keepIds.size < maxCountPerDiagram) {
      keepIds.add(checkpoint.id);
    }
  }

  const idsToDelete = byNewest
    .map((checkpoint) => checkpoint.id)
    .filter((id): id is number => typeof id === "number" && !keepIds.has(id));

  if (idsToDelete.length > 0) {
    await db.checkpoints.bulkDelete(idsToDelete);
  }
  // Every checkpoint write ends here: let the sidebar's count refresh.
  markCheckpointsChanged();
}

async function maybeCreateAutomaticCheckpoint(state: {
  diagrams: Diagram[];
  selectedDiagramId: number | null;
  settings: Settings;
}): Promise<void> {
  const selectedId = state.selectedDiagramId;
  if (!selectedId || !state.settings.checkpoints.enabled) {
    return;
  }

  const migrationStatus = await db.appState.get(
    CHECKPOINT_MIGRATION_STATUS_KEY,
  );
  if (migrationStatus?.value !== "completed") {
    return;
  }

  const diagram = state.diagrams.find((d) => d.id === selectedId);
  if (!diagram || !diagram.id) {
    return;
  }

  let stats = checkpointStatsByDiagramId.get(diagram.id);
  if (!stats) {
    const existingCheckpoints = await db.checkpoints
      .where("diagramId")
      .equals(diagram.id)
      .toArray();
    const latestCheckpointTime = existingCheckpoints.reduce<number>(
      (latest, checkpoint) => {
        const checkpointTime = new Date(checkpoint.createdAt).getTime();
        return checkpointTime > latest ? checkpointTime : latest;
      },
      0,
    );
    stats = {
      meaningfulChanges: 0,
      lastCheckpointAt: latestCheckpointTime || Date.now(),
    };
  }

  const now = Date.now();
  const intervalMs =
    Math.max(1, state.settings.checkpoints.intervalMinutes) * 60 * 1000;
  const hasReachedInterval = now - stats.lastCheckpointAt >= intervalMs;

  if (!hasReachedInterval) {
    checkpointStatsByDiagramId.set(diagram.id, stats);
    return;
  }

  const checkpointNumber = await getNextCheckpointNumber();
  const checkpoint: DiagramCheckpoint = {
    diagramId: diagram.id,
    checkpointNumber,
    type: "automatic",
    data: structuredClone(diagram.data),
    createdAt: new Date(),
    triggerReason: "interval-threshold",
  };

  await db.checkpoints.add(checkpoint);
  await pruneCheckpointsForDiagram(
    diagram.id,
    state.settings.checkpoints.retentionHours,
    state.settings.checkpoints.maxCountPerDiagram,
  );

  checkpointStatsByDiagramId.set(diagram.id, {
    meaningfulChanges: 0,
    lastCheckpointAt: now,
  });
}

export const useStore = create<StoreState>()(
  subscribeWithSelector<StoreState>((set, get) => ({
    diagrams: [],
    diagramsMap: new Map(),
    selectedDiagramId: null,
    selectedNodeId: null,
    selectedEdgeId: null,
    tableFocusRequestToken: 0,
    tableFocusRequestNodeId: null,
    editorSidebarNavigateToken: 0,
    editorSidebarNavigateTargetTab: null,
    aiChatPinnedTableIds: [],
    aiChatPanelOpen: false,
    settings: DEFAULT_SETTINGS,
    isLoading: true,
    clipboard: null,
    lastCursorPosition: null,
    isRelationshipDialogOpen: false,
    loadInitialData: async () => {
      set({ isLoading: true });
      set({ isRelationshipDialogOpen: false });
      const diagrams = await db.diagrams.toArray();
      const selectedDiagramIdState = await db.appState.get("selectedDiagramId");

      // Load settings and merge with defaults to ensure new options have defaults
      const settingsState = await db.appState.get("settings");
      let settings = DEFAULT_SETTINGS;
      if (settingsState && typeof settingsState.value === "string") {
        try {
          const parsed = JSON.parse(settingsState.value);
          settings = {
            ...DEFAULT_SETTINGS,
            ...parsed,
            ai: {
              ...DEFAULT_SETTINGS.ai,
              ...(parsed?.ai || {}),
            },
            checkpoints: {
              ...DEFAULT_SETTINGS.checkpoints,
              ...(parsed?.checkpoints || {}),
            },
          } as Settings;
          settings = sanitizeCheckpointSettings(settings);
        } catch (e) {
          console.error("Failed to parse settings:", e);
        }
      }

      let selectedDiagramId = null;
      if (
        selectedDiagramIdState &&
        typeof selectedDiagramIdState.value === "number"
      ) {
        const diagramExists = diagrams.some(
          (d) => d.id === selectedDiagramIdState.value && !d.deletedAt,
        );
        if (diagramExists) {
          selectedDiagramId = selectedDiagramIdState.value;
        }
      }
      set({
        diagrams,
        diagramsMap: createDiagramsMap(diagrams),
        selectedDiagramId,
        settings,
        isLoading: false,
      });
    },
    setSelectedDiagramId: (id) =>
      set({
        selectedDiagramId: id,
        selectedNodeId: null,
        selectedEdgeId: null,
        aiChatPinnedTableIds: [],
        aiChatPanelOpen: false,
      }),
    setSelectedNodeId: (id) => set({ selectedNodeId: id }),
    setSelectedEdgeId: (id) => set({ selectedEdgeId: id }),
    requestTableFocus: (nodeId) =>
      set((state) => ({
        selectedNodeId: nodeId,
        selectedEdgeId: null,
        tableFocusRequestNodeId: nodeId,
        tableFocusRequestToken: state.tableFocusRequestToken + 1,
      })),
    focusAiChatForTableNode: (tableId) =>
      set((s) => {
        const ids = s.aiChatPinnedTableIds.includes(tableId)
          ? s.aiChatPinnedTableIds
          : [...s.aiChatPinnedTableIds, tableId];
        return {
          selectedNodeId: tableId,
          selectedEdgeId: null,
          aiChatPinnedTableIds: ids,
          aiChatPanelOpen: true,
        };
      }),
    setAiChatPanelOpen: (open) => set({ aiChatPanelOpen: open }),
    clearEditorSidebarNavigateTarget: () =>
      set({ editorSidebarNavigateTargetTab: null }),
    clearAiChatPinnedTables: () => set({ aiChatPinnedTableIds: [] }),
    removeAiChatPinnedTable: (tableId) =>
      set((s) => ({
        aiChatPinnedTableIds: s.aiChatPinnedTableIds.filter((id) => id !== tableId),
      })),
    setAiChatPinnedTableIds: (ids) => set({ aiChatPinnedTableIds: ids }),
    setLastCursorPosition: (position) => set({ lastCursorPosition: position }),
    updateSettings: (newSettings) => {
      set((state) => {
        const updatedSettings = {
          ...state.settings,
          ...newSettings,
          ai: {
            ...state.settings.ai,
            ...(newSettings.ai || {}),
          },
          checkpoints: {
            ...state.settings.checkpoints,
            ...(newSettings.checkpoints || {}),
          },
        };
        const normalizedSettings = sanitizeCheckpointSettings(updatedSettings);
        db.appState
          .put({
            key: "settings",
            value: JSON.stringify(normalizedSettings),
          })
          .catch((error) => {
            console.error("Failed to save settings:", error);
          });
        return { settings: normalizedSettings };
      });
    },
    createDiagram: async (diagramData) => {
      const newDiagram: Diagram = {
        ...diagramData,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const id = await db.diagrams.add(newDiagram);
      set((state) => {
        const updatedDiagrams = [...state.diagrams, { ...newDiagram, id }];
        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
          selectedDiagramId: id,
        };
      });
    },
    importDiagram: async (diagramData, options = {}) => {
      const open = options.open ?? true;
      const newDiagram: Diagram = {
        ...diagramData,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const id = await db.diagrams.add(newDiagram);
      set((state) => {
        const updatedDiagrams = [...state.diagrams, { ...newDiagram, id }];
        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
          ...(open ? { selectedDiagramId: id } : {}),
        };
      });
      return id;
    },
    renameDiagram: (id, name) => {
      set((state) => {
        const updatedDiagrams = state.diagrams.map((d) =>
          d.id === id ? { ...d, name, updatedAt: new Date() } : d,
        );
        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
        };
      });
    },
    duplicateDiagram: async (id) => {
      // Use set to get the current state and perform the duplication
      set((state) => {
        const currentDiagram = getDiagramById(state.diagramsMap, id);
        if (!currentDiagram) {
          return state;
        }

        // Generate a unique name for the duplicate
        const existingNames = new Set(state.diagrams.map((d) => d.name));
        let duplicateName = `${currentDiagram.name} (Copy)`;
        let counter = 1;
        while (existingNames.has(duplicateName)) {
          duplicateName = `${currentDiagram.name} (Copy ${counter})`;
          counter++;
        }

        // Create new IDs for nodes, edges, notes, zones, and drawings
        const nodeIdMap = new Map();
        const newNodes =
          currentDiagram.data.nodes?.map((node) => {
            const newId = `${node.type}-${+new Date()}-${Math.random().toString(36).substr(2, 9)}`;
            nodeIdMap.set(node.id, newId);
            return {
              ...node,
              id: newId,
              selected: false,
            };
          }) || [];

        const newEdges =
          currentDiagram.data.edges?.map((edge) => ({
            ...edge,
            id: `edge-${+new Date()}-${Math.random().toString(36).substr(2, 9)}`,
            source: nodeIdMap.get(edge.source) || edge.source,
            target: nodeIdMap.get(edge.target) || edge.target,
          })) || [];

        const newNotes =
          currentDiagram.data.notes?.map((note) => ({
            ...note,
            id: `${note.type}-${+new Date()}-${Math.random().toString(36).substr(2, 9)}`,
            selected: false,
          })) || [];

        const newZones =
          currentDiagram.data.zones?.map((zone) => ({
            ...zone,
            id: `${zone.type}-${+new Date()}-${Math.random().toString(36).substr(2, 9)}`,
            selected: false,
          })) || [];

        const newDrawings =
          currentDiagram.data.drawings?.map((drawing) => ({
            ...drawing,
            id: `${drawing.type}-${+new Date()}-${Math.random().toString(36).substr(2, 9)}`,
            selected: false,
          })) || [];

        const duplicatedDiagram: Omit<
          Diagram,
          "id" | "createdAt" | "updatedAt"
        > = {
          name: duplicateName,
          dbType: currentDiagram.dbType,
          data: {
            ...currentDiagram.data,
            nodes: newNodes,
            edges: newEdges,
            notes: newNotes,
            zones: newZones,
            drawings: newDrawings,
          },
        };

        const newDiagram: Diagram = {
          ...duplicatedDiagram,
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        // Add to database and update state
        db.diagrams
          .add(newDiagram)
          .then((newId) => {
            set((state) => {
              const updatedDiagrams = [
                ...state.diagrams,
                { ...newDiagram, id: newId },
              ];
              return {
                diagrams: updatedDiagrams,
                diagramsMap: createDiagramsMap(updatedDiagrams),
                selectedDiagramId: newId,
              };
            });
          })
          .catch((error) => {
            console.error("Failed to duplicate diagram:", error);
          });

        return state;
      });
    },
    moveDiagramToTrash: (id) => {
      set((state) => {
        const updatedDiagrams = state.diagrams.map((d) =>
          d.id === id
            ? { ...d, deletedAt: new Date(), updatedAt: new Date() }
            : d,
        );

        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
        };
      });
    },
    restoreDiagram: (id) => {
      set((state) => {
        const updatedDiagrams = state.diagrams.map((d) =>
          d.id === id ? { ...d, deletedAt: null, updatedAt: new Date() } : d,
        );

        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
        };
      });
    },
    permanentlyDeleteDiagram: (id) => {
      void db.aiChatSessions.delete(id).catch((error) => {
        console.error("Failed to delete diagram chat history:", error);
      });
      set((state) => {
        const updatedDiagrams = state.diagrams.filter((d) => d.id !== id);
        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
        };
      });
    },
    updateCurrentDiagramData: (data) => {
      set((state) => {
        const updatedDiagrams = state.diagrams.map((d) =>
          d.id === state.selectedDiagramId
            ? { ...d, data: { ...d.data, ...data }, updatedAt: new Date() }
            : d,
        );
        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
        };
      });
    },
    onNodesChange: (changes) => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;

        const allDiagramNodes = [
          ...(diagram.data.nodes || []),
          ...(diagram.data.notes || []),
          ...(diagram.data.zones || []),
          ...(diagram.data.drawings || []),
        ];
        const updatedNodes = applyNodeChanges(changes, allDiagramNodes);

        const newNodes = updatedNodes.filter(
          (n) => n.type === "table",
        ) as AppNode[];
        const newNotes = updatedNodes.filter(
          (n) => n.type === "note",
        ) as AppNoteNode[];
        const newZones = updatedNodes.filter(
          (n) => n.type === "zone",
        ) as AppZoneNode[];
        const newDrawings = updatedNodes.filter(
          (n) => n.type === "drawing",
        ) as AppDrawingNode[];

        const updatedDiagrams = state.diagrams.map((d) =>
          d.id === state.selectedDiagramId
            ? {
                ...d,
                data: {
                  ...d.data,
                  nodes: newNodes,
                  notes: newNotes,
                  zones: newZones,
                  drawings: newDrawings,
                },
                updatedAt: new Date(),
              }
            : d,
        );

        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
        };
      });
    },
    onEdgesChange: (changes) => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;
        const updatedEdges = applyEdgeChanges(
          changes,
          diagram.data.edges || [],
        ) as AppEdge[];

        const updatedDiagrams = state.diagrams.map((d) =>
          d.id === state.selectedDiagramId
            ? {
                ...d,
                data: { ...d.data, edges: updatedEdges },
                updatedAt: new Date(),
              }
            : d,
        );

        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
        };
      });
    },
    addEdge: (edge) => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;

        const existingEdge = findExistingRelationship(
          diagram.data.edges || [],
          edge.source,
          edge.target,
          edge.sourceHandle || "",
          edge.targetHandle || "",
        );

        // If duplicate exists, don't add it
        if (existingEdge) {
          return state;
        }

        const newEdges = [...(diagram.data.edges || []), edge];

        const updatedDiagrams = state.diagrams.map((d) =>
          d.id === state.selectedDiagramId
            ? {
                ...d,
                data: { ...d.data, edges: newEdges },
                updatedAt: new Date(),
              }
            : d,
        );

        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
        };
      });
    },
    updateNode: (nodeToUpdate) => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;

        const updatedData = { ...diagram.data };

        if (nodeToUpdate.type === "table") {
          const table = stripRenderHints(nodeToUpdate as AppNode);
          updatedData.nodes = (diagram.data.nodes || []).map((node) =>
            node.id === table.id ? table : node,
          );
        } else if (nodeToUpdate.type === "note") {
          updatedData.notes = (diagram.data.notes || []).map((note) =>
            note.id === nodeToUpdate.id ? (nodeToUpdate as AppNoteNode) : note,
          );
        } else if (nodeToUpdate.type === "zone") {
          updatedData.zones = (diagram.data.zones || []).map((zone) =>
            zone.id === nodeToUpdate.id ? (nodeToUpdate as AppZoneNode) : zone,
          );
        } else if (nodeToUpdate.type === "drawing") {
          updatedData.drawings = (diagram.data.drawings || []).map((drawing) =>
            drawing.id === nodeToUpdate.id ? nodeToUpdate : drawing,
          );
        }

        return updateDiagramsWithMap(state.diagrams, (diagrams) =>
          diagrams.map((d) =>
            d.id === state.selectedDiagramId
              ? {
                  ...d,
                  data: updatedData,
                  updatedAt: new Date(),
                }
              : d,
          ),
        );
      });
    },
    deleteNodes: (nodeIds) => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;

        // Firestore: deleting a collection deletes its subcollections with it (one undo restores all).
        const deleteIds = new Set(nodeIds);
        if (getDialect(diagram.dbType).document?.subcollections) {
          for (const id of nodeIds) {
            for (const child of subcollectionDescendants(diagram.data.nodes || [], id)) deleteIds.add(child);
          }
        }
        // One timestamp for the whole batch, so Undo restores everything deleted together.
        const deletedAt = new Date();

        // Helper function to mark table nodes as deleted
        const markAsDeleted = (list: AppNode[] | undefined): AppNode[] =>
          (list || []).map((item) =>
            deleteIds.has(item.id) && item.type === "table" && !item.data?.isDeleted
              ? {
                  ...item,
                  data: {
                    ...item.data,
                    isDeleted: true,
                    deletedAt,
                  },
                }
              : item,
          );

        const nodesWithNewDeletes = markAsDeleted(diagram.data.nodes);
        const allDeletedTables = nodesWithNewDeletes.filter(
          (node) => node.type === "table" && node.data?.isDeleted === true,
        );

        let finalNodes = nodesWithNewDeletes;

        if (allDeletedTables.length > TABLE_SOFT_DELETE_LIMIT) {
          // Sort deleted tables by deletion time (oldest first)
          const sortedDeletedTables = [...allDeletedTables].sort((a, b) => {
            const aTime = a.data?.deletedAt
              ? new Date(a.data.deletedAt).getTime()
              : 0;
            const bTime = b.data?.deletedAt
              ? new Date(b.data.deletedAt).getTime()
              : 0;
            return aTime - bTime;
          });

          const tablesToRemoveCount =
            allDeletedTables.length - TABLE_SOFT_DELETE_LIMIT;
          const tablesToRemove = sortedDeletedTables.slice(
            0,
            tablesToRemoveCount,
          );
          const tableIdsToRemove = new Set(
            tablesToRemove.map((table) => table.id),
          );

          // Permanently remove the oldest deleted tables
          finalNodes = nodesWithNewDeletes.filter(
            (node) => !tableIdsToRemove.has(node.id),
          );
        }

        const filterNotesForDeletion = (notes: AppNoteNode[]): AppNoteNode[] =>
          (notes || []).filter((note) => !nodeIds.includes(note.id));

        const filterZonesForDeletion = (zones: AppZoneNode[]): AppZoneNode[] =>
          (zones || []).filter((zone) => !nodeIds.includes(zone.id));

        return updateDiagramsWithMap(state.diagrams, (diagrams) =>
          diagrams.map((d) =>
            d.id === state.selectedDiagramId
              ? {
                  ...d,
                  data: {
                    ...d.data,
                    nodes: finalNodes,
                    notes: filterNotesForDeletion(d.data.notes || []),
                    zones: filterZonesForDeletion(d.data.zones || []),
                    drawings: (d.data.drawings || []).filter((drawing) => !deleteIds.has(drawing.id)),
                  },
                  updatedAt: new Date(),
                }
              : d,
          ),
        );
      });
    },
    updateEdge: (edgeToUpdate) => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;
        const newEdges = (diagram.data.edges || []).map((edge) =>
          edge.id === edgeToUpdate.id ? edgeToUpdate : edge,
        );
        return updateDiagramsWithMap(state.diagrams, (diagrams) =>
          diagrams.map((d) =>
            d.id === state.selectedDiagramId
              ? {
                  ...d,
                  data: { ...d.data, edges: newEdges },
                  updatedAt: new Date(),
                }
              : d,
          ),
        );
      });
    },
    deleteEdge: (edgeId) => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;
        const newEdges = (diagram.data.edges || []).filter(
          (edge) => edge.id !== edgeId,
        );
        return updateDiagramsWithMap(state.diagrams, (diagrams) =>
          diagrams.map((d) =>
            d.id === state.selectedDiagramId
              ? {
                  ...d,
                  data: { ...d.data, edges: newEdges },
                  updatedAt: new Date(),
                }
              : d,
          ),
        );
      });
    },
    addNode: (node) => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;

        const updatedData = { ...diagram.data };
        if (node.type === "table") {
          updatedData.nodes = [...(diagram.data.nodes || []), node];
        } else if (node.type === "note") {
          updatedData.notes = [...(diagram.data.notes || []), node];
        } else if (node.type === "zone") {
          updatedData.zones = [...(diagram.data.zones || []), node];
        } else if (node.type === "drawing") {
          updatedData.drawings = [...(diagram.data.drawings || []), node];
        }

        return updateDiagramsWithMap(state.diagrams, (diagrams) =>
          diagrams.map((d) =>
            d.id === state.selectedDiagramId
              ? { ...d, data: updatedData, updatedAt: new Date() }
              : d,
          ),
        );
      });
    },
    applyAiDiagramOperations: (raw) => {
      const state = get();
      const diagram = getDiagramById(
        state.diagramsMap,
        state.selectedDiagramId,
      );
      if (!diagram?.id) {
        return { ok: false, error: "No diagram selected.", stage: "precondition" };
      }
      if (diagram.data.isLocked) {
        return { ok: false, error: "Diagram is locked.", stage: "precondition" };
      }

      const parsed = aiPatchSchema.safeParse(raw);
      if (!parsed.success) {
        const msg = parsed.error.issues
          .map((issue) => {
            const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
            return `${path}${issue.message}`;
          })
          .join("; ");
        return {
          ok: false,
          error: msg || "Invalid AI response format.",
          stage: "schema",
        };
      }

      try {
        const { operations, summary } = parsed.data;
        if (operations.length === 0) {
          return summary !== undefined
            ? { ok: true, summary }
            : { ok: true };
        }

        const sim = simulateAiPatch(diagram.data, diagram.dbType, operations);
        if (!sim.ok) {
          return {
            ok: false,
            error: sim.error,
            stage: "simulation",
            operationIndex: sim.operationIndex,
            operation: sim.operation,
            appliedOperations: sim.appliedOperations,
          };
        }

        set((s) =>
          updateDiagramsWithMap(s.diagrams, (diagrams) =>
            diagrams.map((d) =>
              d.id === s.selectedDiagramId
                ? {
                    ...d,
                    data: sim.data,
                    updatedAt: new Date(),
                  }
                : d,
            ),
          ),
        );

        return summary !== undefined ? { ok: true, summary } : { ok: true };
      } catch (e) {
        console.error("applyAiDiagramOperations:", e);
        const msg = e instanceof Error ? e.message : String(e);
        return { ok: false, error: msg, stage: "simulation" };
      }
    },
    undoDelete: () => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;

        const deletedNodes = (diagram.data.nodes || []).filter(
          (n) => n.data?.isDeleted === true && n.data?.deletedAt,
        );

        if (deletedNodes.length === 0) return state;

        const lastDeletedNode = deletedNodes.reduce((latest, current) => {
          const latestTime = new Date(latest?.data?.deletedAt || "").getTime();
          const currentTime = new Date(
            current?.data?.deletedAt || "",
          ).getTime();
          return latestTime > currentTime ? latest : current;
        });

        // Everything deleted in the same action as the latest delete comes back together.
        const lastDeletedTime = new Date(lastDeletedNode.data?.deletedAt || "").getTime();
        const newNodes = (diagram.data.nodes || []).map((n) => {
          const deletedTime = n.data?.isDeleted && n.data?.deletedAt ? new Date(n.data.deletedAt).getTime() : NaN;
          if (n.id === lastDeletedNode.id || deletedTime === lastDeletedTime) {
            return {
              ...n,
              data: {
                ...n.data,
                isDeleted: false,
                deletedAt: undefined as unknown as Date, // Clear the deletion timestamp
              },
            };
          }
          return n;
        });

        return updateDiagramsWithMap(state.diagrams, (diagrams) =>
          diagrams.map((d) =>
            d.id === state.selectedDiagramId
              ? {
                  ...d,
                  data: {
                    ...d.data,
                    nodes: newNodes,
                  },
                  updatedAt: new Date(),
                }
              : d,
          ),
        );
      });
    },

    batchUpdateNodes: (nodesToUpdate) => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;

        const nodeMap = new Map(nodesToUpdate.map((n) => [n.id, n]));

        const newNodes = (diagram.data.nodes || []).map((n) => {
          const updated = nodeMap.get(n.id);
          return updated && updated.type === "table" ? stripRenderHints(updated as AppNode) : n;
        });
        const newNotes = (diagram.data.notes || []).map((n) => {
          const updated = nodeMap.get(n.id);
          return updated && updated.type === "note"
            ? (updated as AppNoteNode)
            : n;
        });
        const newZones = (diagram.data.zones || []).map((n) => {
          const updated = nodeMap.get(n.id);
          return updated && updated.type === "zone"
            ? (updated as AppZoneNode)
            : n;
        });
        const newDrawings = (diagram.data.drawings || []).map((n) => {
          const updated = nodeMap.get(n.id);
          return updated && updated.type === "drawing" ? updated : n;
        });

        return updateDiagramsWithMap(state.diagrams, (diagrams) =>
          diagrams.map((d) =>
            d.id === state.selectedDiagramId
              ? {
                  ...d,
                  data: {
                    ...d.data,
                    nodes: newNodes,
                    notes: newNotes,
                    zones: newZones,
                    drawings: newDrawings,
                  },
                  updatedAt: new Date(),
                }
              : d,
          ),
        );
      });
    },
    copyNodes: (nodes) => {
      set({ clipboard: nodes });
    },
    pasteNodes: (position) => {
      set((state) => {
        const { clipboard, diagrams, selectedDiagramId } = state;
        if (
          !clipboard ||
          clipboard.length === 0 ||
          selectedDiagramId === null
        ) {
          return state;
        }

        const diagram = diagrams.find((d) => d.id === selectedDiagramId);
        if (!diagram) return state;

        const existingLabels = new Set(
          diagram.data.nodes.map((n) => n.data.label),
        );

        const newNodes: AppNode[] = [];
        const newNotes: AppNoteNode[] = [];
        const pastedTableIds = new Map<string, string>();

        clipboard.forEach((node, index) => {
          const newNodeId = createRuntimeSafeNodeId(node.type, index);
          if (node.type === "table") pastedTableIds.set(node.id, newNodeId);
          const newPosition = {
            x: position.x + index * 20,
            y: position.y + index * 20,
          };

          if (node.type === "table") {
            let newLabel = `${node.data.label}_copy`;
            let i = 1;
            while (existingLabels.has(newLabel)) {
              newLabel = `${node.data.label}_copy_${i++}`;
            }
            existingLabels.add(newLabel);

            // A copy is a new collection to PocketBase and an ordinary table to Supabase.
            const { isExternal: _external, pocketbase, ...data } = node.data;
            void _external;
            const { id: _pbId, ...pocketbaseCopy } = pocketbase ?? { type: "base", rules: {} };
            void _pbId;
            const newTableNode: AppNode = {
              ...node,
              id: newNodeId,
              position: newPosition,
              data: {
                ...data,
                label: newLabel,
                ...(pocketbase ? { pocketbase: { ...pocketbaseCopy, system: false } } : {}),
              },
              selected: false,
            };
            newNodes.push(newTableNode);
          } else if (node.type === "note") {
            const newNoteNode: AppNoteNode = {
              ...node,
              id: newNodeId,
              position: newPosition,
              selected: false,
            };
            newNotes.push(newNoteNode);
          }
        });

        // MongoDB references between pasted collections follow the copies.
        // Firestore subcollections pasted with their parent stay under the copy.
        const remappedNodes = newNodes.map((n) =>
          remapParentCollection(
            n.data.columns?.some((c) => c.ref)
              ? { ...n, data: { ...n.data, columns: remapReferences(n.data.columns, pastedTableIds, new Map()) } }
              : n,
            pastedTableIds,
          ),
        );

        const updatedDiagram = {
          ...diagram,
          data: {
            ...diagram.data,
            nodes: [...(diagram.data.nodes || []), ...remappedNodes],
            notes: [...(diagram.data.notes || []), ...newNotes],
          },
          updatedAt: new Date(),
        };

        const updatedDiagrams = diagrams.map((d) =>
          d.id === selectedDiagramId ? updatedDiagram : d,
        );

        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
          clipboard: null,
          // Clear the cursor position after paste
          lastCursorPosition: null,
        };
      });
    },
    setIsRelationshipDialogOpen: (value) => {
      set({ isRelationshipDialogOpen: value });
    },
    reorganizeTables: () => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;

        const tables = diagram.data.nodes || [];
        // Subcollection links count as relationships, so children are placed near their parent.
        const relationships = [...diagramEdges(diagram), ...diagramSubcollectionEdges(diagram)];
        const zones = diagram.data.zones || [];

        // Use the zone-aware layout algorithm
        const organizedTables = organizeTablesByRelationshipsWithZones(
          tables,
          relationships,
          zones,
        );

        // A line's own bends belonged to where its tables were, so a line whose table moved is routed again.
        const before = new Map(tables.map((table) => [table.id, table.position]));
        const moved = new Set(
          organizedTables
            .filter((table) => {
              const was = before.get(table.id);
              return was?.x !== table.position.x || was?.y !== table.position.y;
            })
            .map((table) => table.id),
        );
        const edges = (diagram.data.edges || []).map((edge) =>
          edge.data && hasRoute(edge.data) && (moved.has(edge.source) || moved.has(edge.target))
            ? { ...edge, data: withoutRoute(edge.data) as AppEdge["data"] & object }
            : edge,
        );
        const nodes = organizedTables.map((table) =>
          table.data.columns?.some((column) => hasRoute(column.ref) && (moved.has(table.id) || moved.has(column.ref?.tableId ?? "")))
            ? {
                ...table,
                data: {
                  ...table.data,
                  columns: table.data.columns.map((column) => (column.ref ? { ...column, ref: withoutRoute(column.ref) } : column)),
                },
              }
            : table,
        );

        return updateDiagramsWithMap(state.diagrams, (diagrams) =>
          diagrams.map((d) =>
            d.id === state.selectedDiagramId
              ? {
                  ...d,
                  data: { ...d.data, nodes, edges },
                  updatedAt: new Date(),
                }
              : d,
          ),
        );
      });
    },
    toggleLock: () => {
      set((state) => {
        const diagram = getDiagramById(
          state.diagramsMap,
          state.selectedDiagramId,
        );
        if (!diagram) return state;

        const currentLockState = diagram.data.isLocked ?? false;
        const newLockState = !currentLockState;

        return updateDiagramsWithMap(state.diagrams, (diagrams) =>
          diagrams.map((d) =>
            d.id === state.selectedDiagramId
              ? {
                  ...d,
                  data: { ...d.data, isLocked: newLockState },
                  updatedAt: new Date(),
                }
              : d,
          ),
        );
      });
    },
    createCheckpoint: async (type = "manual", triggerReason, label) => {
      const { selectedDiagramId, diagramsMap, settings } = get();
      if (!selectedDiagramId) {
        return null;
      }

      const diagram = diagramsMap.get(selectedDiagramId);
      if (!diagram || !diagram.id) {
        return null;
      }

      const checkpointNumber = await getNextCheckpointNumber();
      const trimmedLabel = label?.trim();
      const checkpoint: DiagramCheckpoint = {
        diagramId: diagram.id,
        checkpointNumber,
        type,
        data: structuredClone(diagram.data),
        createdAt: new Date(),
        ...(trimmedLabel ? { label: trimmedLabel } : {}),
        ...(triggerReason ? { triggerReason } : {}),
      };

      const id = await db.checkpoints.add(checkpoint);
      await pruneCheckpointsForDiagram(
        diagram.id,
        settings.checkpoints.retentionHours,
        settings.checkpoints.maxCountPerDiagram,
      );
      checkpointStatsByDiagramId.set(diagram.id, {
        meaningfulChanges: 0,
        lastCheckpointAt: Date.now(),
      });

      return { ...checkpoint, id };
    },
    listCheckpoints: async (
      diagramId?: number,
    ): Promise<DiagramCheckpoint[]> => {
      const selectedId = diagramId ?? get().selectedDiagramId;
      if (!selectedId) {
        return [];
      }
      const checkpoints = await db.checkpoints
        .where("diagramId")
        .equals(selectedId)
        .toArray();
      return checkpoints.sort(
        (a, b) => b.checkpointNumber - a.checkpointNumber,
      );
    },
    restoreCheckpoint: async (checkpointId) => {
      const checkpoint = await db.checkpoints.get(checkpointId);
      if (!checkpoint) {
        return false;
      }

      // Restoring replaces the diagram: keep the version being replaced as a checkpoint first,
      // so a restore can itself be undone from the history.
      if (get().selectedDiagramId === checkpoint.diagramId) {
        await get().createCheckpoint(
          "manual",
          "before-restore",
          `Before restoring #${checkpoint.checkpointNumber}`,
        );
      }

      await db.transaction("rw", db.diagrams, async () => {
        await db.diagrams
          .where("id")
          .equals(checkpoint.diagramId)
          .modify((diagram) => {
            diagram.data = structuredClone(checkpoint.data);
            diagram.updatedAt = new Date();
          });
      });

      set((state) => {
        const updatedDiagrams = state.diagrams.map((diagram) =>
          diagram.id === checkpoint.diagramId
            ? {
                ...diagram,
                data: structuredClone(checkpoint.data),
                updatedAt: new Date(),
              }
            : diagram,
        );
        return {
          diagrams: updatedDiagrams,
          diagramsMap: createDiagramsMap(updatedDiagrams),
          selectedDiagramId: checkpoint.diagramId,
        };
      });

      return true;
    },
    runCheckpointMigration: async () => {
      try {
        return await runCheckpointMigrationInDb();
      } catch (error) {
        await db.appState.put({
          key: CHECKPOINT_MIGRATION_STATUS_KEY,
          value: "failed",
        });
        throw error;
      }
    },
    runAutomaticCheckpointTick: async () => {
      const { diagrams, selectedDiagramId, settings, isLoading } = get();
      if (isLoading) {
        return;
      }

      try {
        await maybeCreateAutomaticCheckpoint({
          diagrams,
          selectedDiagramId,
          settings,
        });
      } catch (error) {
        console.error("Failed automatic checkpoint capture:", error);
      }
    },
  })),
);

useStore.subscribe(
  (state: StoreState) => ({
    diagrams: state.diagrams,
    selectedDiagramId: state.selectedDiagramId,
    isLoading: state.isLoading,
  }),
  (state: Pick<StoreState, "diagrams" | "selectedDiagramId" | "isLoading">) => {
    if (!state.isLoading) {
      markSaving();
      debouncedSave(state.diagrams, state.selectedDiagramId);
    }
  },
  { equalityFn: shallow },
);

// Undo / redo records every content change of the open diagram (see history.ts).
installHistory(useStore);
