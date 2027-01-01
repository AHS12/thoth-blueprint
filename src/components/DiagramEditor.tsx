import { i18n } from "@/i18n";
import { tableColors } from "@/lib/colors";
import { colors, DbRelationship, relationshipTypes } from "@/lib/constants";
import { type AppEdge, type AppNode, type AppNoteNode, type AppZoneNode, type EdgeData, type ProcessedEdge, type ProcessedNode } from "@/lib/types";
import { DEFAULT_NODE_SPACING, DEFAULT_TABLE_HEIGHT, DEFAULT_TABLE_WIDTH, findExistingRelationship, findNonOverlappingPosition, getCanvasDimensions, getColumnId, isNodeInLockedZone } from "@/lib/utils";
import { EmptyCanvasOverlay } from "./EmptyCanvasOverlay";
import { entityLabel, getDialect, initialColumns, newEntityNamePrefix } from "@/lib/dialects";
import { usableBends, withoutRoute } from "@/lib/edgeBends";
import { EDGE_LABEL_MIN_ZOOM, edgeLabelDetail } from "@/lib/edgeLabels";
import { isUsableViewport, usableViewport } from "@/lib/viewport";
import { diagramEdges, isReferenceEdgeId, referenceStatus } from "@/lib/document/references";
import { addSubcollection } from "@/lib/document/subcollectionActions";
import { collectionPaths, diagramSubcollectionEdges, isSubcollectionEdgeId, subcollectionChildId } from "@/lib/document/subcollections";
import { undo } from "@/store/history";
import { embedFieldReference, extractFieldToCollection, setFieldReference, setReferenceRoute } from "@/lib/document/referenceActions";
import { useStore, type StoreState } from "@/store/store";
import { useUiRequest } from "@/store/uiStore";
import { showError, showInfo, showSuccess, showUndoable } from "@/utils/toast";
import { type Connection, type FlowInstance, type Viewport } from "thoth-flow";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from "react";
import { useDebouncedCallback } from "use-debounce";
import { useShallow } from "zustand/react/shallow";
import GpuDiagramCanvas, { type GpuDiagramActions } from "./gpu/GpuDiagramCanvas";
import { ReorganizeWarningDialog } from "./ReorganizeWarningDialog";

/** Relationship lines are easy to hover and grab: React Flow's 20 px, wider than Thoth Flow's 12. */
const EDGE_HIT_WIDTH = 20;

interface Reused<T> {
  source: object;
  signature: string;
  value: T;
}

/**
 * Returns last render's object for an item whose source object and signature (the
 * other inputs it was built from) are unchanged, and builds a new one otherwise.
 * Thoth Flow re-routes and re-draws an edge, or the edges of a node, only when the
 * object changes, so with 5,000 tables a selection or a drop must not rebuild them all.
 */
function reuse<T>(
  previous: ReadonlyMap<string, Reused<T>>,
  next: Map<string, Reused<T>>,
  id: string,
  source: object,
  signature: string,
  build: () => T,
): T {
  const hit = previous.get(id);
  const value = hit && hit.source === source && hit.signature === signature ? hit.value : build();
  next.set(id, { source, signature, value });
  return value;
}

interface DiagramEditorProps {
  setRfInstance: (instance: FlowInstance | null) => void;
  /** Opens the sidebar sheet; used by the small-screen menu button in the canvas controls. */
  onOpenSidebar: () => void;
  /** Shows the sidebar (phones: the slide-in panel; desktop: expands it if collapsed). */
  onRevealSidebar: () => void;
}

/** Shown once per session when the canvas has to draw without a GPU. */
let fallbackNoticeShown = false;

const DiagramEditor = forwardRef(
  ({ setRfInstance, onOpenSidebar, onRevealSidebar }: DiagramEditorProps, ref) => {
    const selectedDiagramId = useStore((state) => state.selectedDiagramId);
    const diagramsMap = useStore((state) => state.diagramsMap);

    const diagram = useMemo(() =>
      selectedDiagramId !== null ? diagramsMap.get(selectedDiagramId) : undefined,
      [diagramsMap, selectedDiagramId]
    );
    const dialect = getDialect(diagram?.dbType);

    // The canvas's imperative API (viewport, selection, coordinate conversion, export).
    const rfInstanceRef = useRef<FlowInstance | null>(null);

    const {
      onNodesChange,
      addEdge: addEdgeToStore,
      updateCurrentDiagramData,
      deleteNodes,
      updateNode,
      addNode,
      undoDelete,
      batchUpdateNodes,
      copyNodes,
      selectedNodeId,
      setSelectedNodeId,
      selectedEdgeId,
      setSelectedEdgeId,
      tableFocusRequestToken,
      tableFocusRequestNodeId,
      setLastCursorPosition,
      pasteNodes,
      clipboard,
      settings,
      setIsAddRelationshipDialogOpen,
      reorganizeTables,
      toggleLock,
    } = useStore(
      useShallow((state: StoreState) => ({
        onNodesChange: state.onNodesChange,
        addEdge: state.addEdge,
        updateCurrentDiagramData: state.updateCurrentDiagramData,
        deleteNodes: state.deleteNodes,
        updateNode: state.updateNode,
        addNode: state.addNode,
        undoDelete: state.undoDelete,
        batchUpdateNodes: state.batchUpdateNodes,
        copyNodes: state.copyNodes,
        selectedNodeId: state.selectedNodeId,
        setSelectedNodeId: state.setSelectedNodeId,
        selectedEdgeId: state.selectedEdgeId,
        setSelectedEdgeId: state.setSelectedEdgeId,
        tableFocusRequestToken: state.tableFocusRequestToken,
        tableFocusRequestNodeId: state.tableFocusRequestNodeId,
        setLastCursorPosition: state.setLastCursorPosition,
        pasteNodes: state.pasteNodes,
        clipboard: state.clipboard,
        settings: state.settings,
        setIsAddRelationshipDialogOpen: state.setIsRelationshipDialogOpen,
        reorganizeTables: state.reorganizeTables,
        toggleLock: state.toggleLock,
      }))
    );
    const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
    const [isReorganizeDialogOpen, setIsReorganizeDialogOpen] = useState(false);
    const [isSpacePressed, setIsSpacePressed] = useState(false);
    const [isDrawing, setIsDrawing] = useState(false);

    const nodes = useMemo(() => diagram?.data.nodes || [], [diagram?.data.nodes]);
    const edges = useMemo(
      () => {
        const source = diagram ? { dbType: diagram.dbType, data: diagram.data } : undefined;
        return [...diagramEdges(source), ...diagramSubcollectionEdges(source)];
      },
      // Re-derive only when tables or stored edges change, not on viewport saves.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [diagram?.dbType, diagram?.data.nodes, diagram?.data.edges],
    );
    const notes = useMemo(() => diagram?.data.notes || [], [diagram?.data.notes]);
    const zones = useMemo(() => diagram?.data.zones || [], [diagram?.data.zones]);
    const drawings = useMemo(() => diagram?.data.drawings || [], [diagram?.data.drawings]);
    const isLocked = useMemo(() => diagram?.data.isLocked ?? false, [diagram?.data.isLocked]);

    const visibleNodes = useMemo(() => nodes.filter((n) => !n.data.isDeleted), [nodes]);

    const handleTableCopy = useCallback((ids: string[]) => {
      const { diagramsMap: latestDiagramsMap, selectedDiagramId: latestSelectedDiagramId } = useStore.getState();
      if (latestSelectedDiagramId === null) return;

      const activeDiagram = latestDiagramsMap.get(latestSelectedDiagramId);
      if (!activeDiagram) return;

      const tableMap = new Map((activeDiagram.data.nodes || []).map((node) => [node.id, node]));
      const nodesToCopy = ids
        .map((id) => tableMap.get(id))
        .filter((node): node is AppNode => Boolean(node) && !node?.data.isDeleted);

      if (nodesToCopy.length === 0) return;

      copyNodes(nodesToCopy);
      showSuccess(i18n.t("editor:toasts.copied", { count: nodesToCopy.length }));
    }, [copyNodes]);

    const handleNoteUpdate = useCallback((id: string, data: Partial<import('@/lib/types').NoteNodeData>) => {
      const { diagramsMap: latestDiagramsMap, selectedDiagramId: latestSelectedDiagramId } = useStore.getState();
      if (latestSelectedDiagramId === null) return;

      const activeDiagram = latestDiagramsMap.get(latestSelectedDiagramId);
      const note = activeDiagram?.data.notes?.find((n) => n.id === id);
      if (note) {
        updateNode({ ...note, data: { ...note.data, ...data } });
      }
    }, [updateNode]);

    const handleZoneUpdate = useCallback((id: string, data: Partial<import('@/lib/types').ZoneNodeData>) => {
      const { diagramsMap: latestDiagramsMap, selectedDiagramId: latestSelectedDiagramId } = useStore.getState();
      if (latestSelectedDiagramId === null) return;

      const activeDiagram = latestDiagramsMap.get(latestSelectedDiagramId);
      const zone = activeDiagram?.data.zones?.find((z) => z.id === id);
      if (zone) {
        updateNode({ ...zone, data: { ...zone.data, ...data } });
      }
    }, [updateNode]);

    const onCreateNoteAtPosition = useCallback((position: { x: number; y: number }) => {
      const newNote: AppNoteNode = {
        id: `note-${+new Date()}`, type: 'note', position, width: 192, height: 192, data: { text: i18n.t("editor:note.defaultText") },
      };
      addNode(newNote);
    }, [addNode]);

    const onCreateZoneAtPosition = useCallback((position: { x: number; y: number }) => {
      const { diagramsMap: latestDiagramsMap, selectedDiagramId: latestSelectedDiagramId } = useStore.getState();
      if (latestSelectedDiagramId === null) return;

      const activeDiagram = latestDiagramsMap.get(latestSelectedDiagramId);
      if (!activeDiagram) return;

      const visibleZones = activeDiagram.data.zones || [];
      const zoneName = i18n.t("editor:zone.defaultName", { number: visibleZones.length + 1 });
      const newZone: AppZoneNode = {
        id: `zone-${+new Date()}`, type: 'zone', position, width: 300, height: 300, zIndex: -1, data: { name: zoneName },
      };
      addNode(newZone);
    }, [addNode]);

    const onCreateTableAtPosition = useCallback((position: { x: number; y: number }) => {
      const {
        diagramsMap: latestDiagramsMap,
        selectedDiagramId: latestSelectedDiagramId,
        settings: latestSettings,
      } = useStore.getState();
      if (latestSelectedDiagramId === null) return;

      const activeDiagram = latestDiagramsMap.get(latestSelectedDiagramId);
      if (!activeDiagram) return;

      const visibleNodes = (activeDiagram.data.nodes || []).filter((n: AppNode) => !n.data.isDeleted);
      const tableName = `${newEntityNamePrefix(activeDiagram.dbType)}_${visibleNodes.length + 1}`;
      const defaultPosition = { x: position.x - 144, y: position.y - 50 };
      const canvasDimensions = getCanvasDimensions();
      const viewportBounds = rfInstanceRef.current ? {
        x: rfInstanceRef.current.getViewport().x,
        y: rfInstanceRef.current.getViewport().y,
        width: canvasDimensions.width,
        height: canvasDimensions.height,
        zoom: rfInstanceRef.current.getViewport().zoom
      } : undefined;

      let finalPosition = defaultPosition;
      if (!latestSettings.allowTableOverlapDuringCreation) {
        finalPosition = findNonOverlappingPosition(visibleNodes, defaultPosition, DEFAULT_TABLE_WIDTH, DEFAULT_TABLE_HEIGHT, DEFAULT_NODE_SPACING, viewportBounds);
      }

      const newNode: AppNode = {
        id: `${tableName}-${+new Date()}`,
        type: "table",
        position: finalPosition,
        data: {
          label: tableName,
          color: tableColors[Math.floor(Math.random() * tableColors.length)] ?? colors.DEFAULT_TABLE_COLOR,
          columns: initialColumns(activeDiagram.dbType),
          order: visibleNodes.length,
        },
      };
      addNode(newNode);
    }, [addNode]);

    useEffect(() => {
      if (selectedNodeId && rfInstanceRef.current && settings.focusTableDuringSelection) {
        const node = rfInstanceRef.current.getNode(selectedNodeId);
        if (node) {
          rfInstanceRef.current.fitView({
            nodes: [{ id: selectedNodeId }],
            duration: 300, // smooth transition
            maxZoom: 1.2,   // prevent zooming in too close
          });
        }
      }
    }, [selectedNodeId, settings.focusTableDuringSelection]);

    useEffect(() => {
      if (!tableFocusRequestNodeId || !rfInstanceRef.current) return;

      const node = rfInstanceRef.current.getNode(tableFocusRequestNodeId);
      if (!node) return;

      rfInstanceRef.current.fitView({
        nodes: [{ id: tableFocusRequestNodeId }],
        duration: 300,
        maxZoom: 1.2,
      });
    }, [tableFocusRequestToken, tableFocusRequestNodeId]);

    useEffect(() => {
      if (selectedEdgeId && rfInstanceRef.current && settings.focusRelDuringSelection) {
        const edge = rfInstanceRef.current.getEdge(selectedEdgeId);
        if (edge) {
          rfInstanceRef.current.fitView({
            nodes: [{ id: edge.source }, { id: edge.target }],
            duration: 300, // smooth transition
            maxZoom: 1.2,   // prevent zooming in too close
          });
        }
      }
    }, [selectedEdgeId, settings.focusRelDuringSelection]);

    const handleViewportChange = useDebouncedCallback((viewport: Viewport) => {
      // Never store a viewport the editor could not open again.
      if (diagram && isUsableViewport(viewport)) {
        updateCurrentDiagramData({ viewport });
      }
    }, 500);

    // Edge labels are left out when zoomed far out. Thoth Flow re-records an edge's
    // decorations only when the edge changes, so the threshold has to live in edge data.
    const [zoomShowsLabels, setZoomShowsLabels] = useState(
      () => (usableViewport(diagram?.data.viewport)?.zoom ?? 1) >= EDGE_LABEL_MIN_ZOOM,
    );
    const handleCanvasViewportChange = useCallback((viewport: Viewport) => {
      setZoomShowsLabels(viewport.zoom >= EDGE_LABEL_MIN_ZOOM);
      handleViewportChange(viewport);
    }, [handleViewportChange]);

    const edgeLabelMode = zoomShowsLabels ? settings.edgeLabels : "off";
    const edgeMarkers = settings.edgeMarkers;
    // Labels read column names and are placed around tables, so while they are on, a table
    // change rebuilds the edges and every label is placed again.
    const labelNodes = edgeLabelMode === "off" ? undefined : nodes;
    // Labels are placed around tables and each other, so while they are on, a table change
    // rebuilds every edge (as the comment above says); otherwise only edges whose inputs changed.
    const labelGeneration = useRef(0);
    const labelStamp = useMemo(() => (labelNodes ? ++labelGeneration.current : 0), [labelNodes]);
    const processedEdgeCache = useRef(new Map<string, Reused<ProcessedEdge>>());
    const processedEdges = useMemo((): ProcessedEdge[] => {
      const nodesById = new Map((labelNodes ?? []).map((node) => [node.id, node]));
      const previous = processedEdgeCache.current;
      const next = new Map<string, Reused<ProcessedEdge>>();
      const result = edges.map((edge) => {
        const detail = edgeLabelDetail(edge, nodesById, edgeLabelMode);
        const isHighlighted = edge.source === selectedNodeId || edge.target === selectedNodeId || edge.id === selectedEdgeId || edge.id === hoveredEdgeId;
        const signature = `${isHighlighted ? 1 : 0}|${isLocked ? 1 : 0}|${edgeMarkers}|${edgeLabelMode}|${labelStamp}|${detail ?? ""}`;
        return reuse(previous, next, edge.id, edge, signature, (): ProcessedEdge => ({
          ...edge,
          type: usableBends(edge.data?.bends).length > 0 ? "bent" : "custom",
          selectable: !isLocked,
          interactionWidth: EDGE_HIT_WIDTH,
          // Composite keys and derived document links can't be moved by one end.
          ...(edge.data?.isComposite || edge.data?.kind ? { reconnectable: false } : {}),
          data: {
            ...edge.data,
            relationship: edge.data?.relationship || relationshipTypes[1]?.value || DbRelationship.ONE_TO_MANY,
            isHighlighted,
            ...(edgeLabelMode === "off" ? {} : { edgeLabel: detail ? { detail } : {} }),
            ...(edgeMarkers === "crowsfoot" ? { endMarkers: edgeMarkers } : {}),
          },
        }));
      });
      processedEdgeCache.current = next;
      return result;
    }, [edges, labelNodes, labelStamp, edgeLabelMode, edgeMarkers, selectedNodeId, selectedEdgeId, hoveredEdgeId, isLocked]);

    /**
     * Why a connection between two columns can't become a relationship, or null when it can.
     * Asked by the canvas while a connection is dragged (the line turns red on a rejected
     * column), on drop, and when an edge end is moved (`ignoreEdgeId` is that edge).
     */
    const connectionProblem = useCallback((connection: Connection, ignoreEdgeId?: string): string | null => {
      const { source, target, sourceHandle, targetHandle } = connection;
      if (!source || !target || !sourceHandle || !targetHandle) return i18n.t("editor:connection.problem.connectColumns");

      const { diagramsMap: latestDiagramsMap, selectedDiagramId: latestSelectedDiagramId } = useStore.getState();
      const activeDiagram = latestSelectedDiagramId === null ? undefined : latestDiagramsMap.get(latestSelectedDiagramId);
      if (!activeDiagram || !getDialect(activeDiagram.dbType).manualRelationships) return i18n.t("editor:connection.problem.notAllowed");
      if (activeDiagram.data.isLocked) return i18n.t("editor:connection.problem.locked");

      const sourceNode = activeDiagram.data.nodes.find((n) => n.id === source);
      const targetNode = activeDiagram.data.nodes.find((n) => n.id === target);
      const sourceColumnId = getColumnId(sourceHandle);
      const targetColumnId = getColumnId(targetHandle);
      const sourceColumn = sourceNode?.data.columns.find(c => c.id === sourceColumnId);
      const targetColumn = targetNode?.data.columns.find(c => c.id === targetColumnId);
      if (!sourceColumn || !targetColumn) return i18n.t("editor:connection.problem.connectColumns");
      if (source === target && sourceColumnId === targetColumnId) return i18n.t("editor:connection.problem.selfReference");
      if (sourceColumn.type !== targetColumn.type) return i18n.t("editor:connection.problem.typeMismatch");

      const others = activeDiagram.data.edges.filter((edge) => edge.id !== ignoreEdgeId);
      if (findExistingRelationship(others, source, target, sourceHandle, targetHandle)) return i18n.t("editor:connection.problem.exists");
      return null;
    }, []);

    const onConnect = useCallback((connection: Connection) => {
      const problem = connectionProblem(connection);
      if (problem) {
        showError(i18n.t("editor:connection.cannotCreate", { problem }));
        return;
      }
      const { source, target, sourceHandle, targetHandle } = connection;
      const newEdge: AppEdge = {
        ...connection,
        id: `${source}-${target}-${sourceHandle}-${targetHandle}`,
        type: "custom",
        data: { relationship: relationshipTypes[1]?.value || DbRelationship.ONE_TO_MANY },
      };
      addEdgeToStore(newEdge);
    }, [connectionProblem, addEdgeToStore]);

    /** Moves one end of a stored relationship to another column, keeping its id, type and options. */
    const onReconnect = useCallback((edgeId: string, connection: Connection) => {
      const problem = connectionProblem(connection, edgeId);
      if (problem) {
        showError(i18n.t("editor:connection.cannotMove", { problem }));
        return;
      }
      const state = useStore.getState();
      const active = state.selectedDiagramId === null ? undefined : state.diagramsMap.get(state.selectedDiagramId);
      const edge = active?.data.edges.find((candidate) => candidate.id === edgeId);
      // Composite keys span several columns; one dragged end can't say which pair moved.
      if (!edge || edge.data?.isComposite) return;
      const sourceColumnId = getColumnId(connection.sourceHandle ?? "");
      const targetColumnId = getColumnId(connection.targetHandle ?? "");
      // The old bends belonged to the old route.
      const data: EdgeData = { relationship: relationshipTypes[1]?.value || DbRelationship.ONE_TO_MANY, ...withoutRoute(edge.data ?? {}) };
      state.updateEdge({
        ...edge,
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle ?? null,
        targetHandle: connection.targetHandle ?? null,
        data: {
          ...data,
          ...(data.sourceColumns ? { sourceColumns: [sourceColumnId] } : {}),
          ...(data.targetColumns ? { targetColumns: [targetColumnId] } : {}),
        },
      });
    }, [connectionProblem]);

    // Hold Space to pan with the mouse even when free panning is off.
    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.code === "Space") {
          const activeTag = (document.activeElement?.tagName || "").toLowerCase();
          if (activeTag !== "input" && activeTag !== "textarea" && activeTag !== "select") {
            e.preventDefault();
            setIsSpacePressed(true);
          }
        }
      };
      const handleKeyUp = (e: KeyboardEvent) => {
        if (e.code === "Space") {
          setIsSpacePressed(false);
        }
      };
      window.addEventListener("keydown", handleKeyDown);
      window.addEventListener("keyup", handleKeyUp);
      return () => {
        window.removeEventListener("keydown", handleKeyDown);
        window.removeEventListener("keyup", handleKeyUp);
      };
    }, []);

    const handlePenChange = useCallback((pen: { penColor?: string; penWidth?: number }) => useStore.getState().updateSettings(pen), []);

    const handleReorganizeClick = useCallback(() => {
      setIsReorganizeDialogOpen(true);
    }, []);

    useUiRequest(["editor.reorganize"], () => {
      if (!isLocked) setIsReorganizeDialogOpen(true);
    });

    const handleReorganizeConfirm = useCallback(() => {
      reorganizeTables();
      setIsReorganizeDialogOpen(false);
    }, [reorganizeTables]);

    const handleReorganizeCancel = useCallback(() => {
      setIsReorganizeDialogOpen(false);
    }, []);

    useImperativeHandle(ref, () => ({
      undoDelete,
      batchUpdateNodes,
    }));

    const processedNodeCache = useRef(new Map<string, Reused<ProcessedNode>>());
    const combinedNodes = useMemo((): ProcessedNode[] => {
      const previous = processedNodeCache.current;
      const next = new Map<string, Reused<ProcessedNode>>();
      // Dragging is decided by the diagram lock and by locked zones.
      const labels = dialect.fieldReferences ? new Map(visibleNodes.map((n) => [n.id, n.data.label])) : null;
      // Firestore: a subcollection's card is titled with its path, users/{userId}/orders.
      const paths = dialect.document?.subcollections ? collectionPaths(visibleNodes) : null;
      const hasLockedZone = zones.some((zone) => zone.data.isLocked);
      const processedNodes = visibleNodes.map((node): ProcessedNode => {
        const draggable = !isLocked && !(hasLockedZone && isNodeInLockedZone(node, zones));
        if (!labels) {
          return reuse(previous, next, node.id, node, draggable ? "1" : "0", () => ({ ...node, draggable }));
        }
        // MongoDB: no connection handles, and each referencing field shows its target.
        const references: Record<string, string | null> = {};
        for (const column of node.data.columns ?? []) {
          if (column.ref) references[column.id] = referenceStatus(column.ref, visibleNodes) === "ok" ? (labels.get(column.ref.tableId) ?? null) : null;
        }
        const path = paths?.get(node.id);
        const title = path && path !== node.data.label ? { title: path } : {};
        const signature = `${draggable ? 1 : 0}|${JSON.stringify(references)}|${path ?? ""}`;
        return reuse(previous, next, node.id, node, signature, () => (
          { ...node, draggable, data: { ...node.data, renderHints: { hideHandles: true, references, ...title } } }
        ));
      });

      const processedNotes = notes.map((note): ProcessedNode => {
        const locked = isLocked || (hasLockedZone && isNodeInLockedZone(note, zones));
        return reuse(previous, next, note.id, note, locked ? "1" : "0", () => ({
          ...note,
          data: { ...note.data, isPositionLocked: locked },
          draggable: !locked,
        }));
      });

      const processedZones = zones.map((zone): ProcessedNode => {
        const draggable = !isLocked && !zone.data.isLocked;
        return reuse(previous, next, zone.id, zone, draggable ? "1" : "0", () => ({ ...zone, draggable }));
      });

      const processedDrawings = drawings.map((drawing): ProcessedNode => {
        const draggable = !isLocked && !(hasLockedZone && isNodeInLockedZone(drawing, zones));
        // The eraser leaves what can't be deleted.
        return reuse(previous, next, drawing.id, drawing, draggable ? "1" : "0", () => ({ ...drawing, draggable, deletable: draggable }));
      });

      processedNodeCache.current = next;
      return [...processedNodes, ...processedNotes, ...processedZones, ...processedDrawings];
    }, [visibleNodes, notes, zones, drawings, isLocked, dialect.fieldReferences, dialect.document?.subcollections]);

    // Thoth Flow draws with WebGL2 and switches to its Canvas 2D renderer by itself
    // when there is no usable GPU; let the user know once why large diagrams may be slower.
    const handleRendererFallback = useCallback((error: Error) => {
      console.info("No usable GPU, the canvas is drawing with Canvas 2D:", error.message);
      if (fallbackNoticeShown) return;
      fallbackNoticeShown = true;
      showInfo(i18n.t("editor:toasts.rendererFallback"));
    }, []);

    const handleRendererError = useCallback((error: Error) => {
      console.error("The diagram canvas could not start:", error);
      showError(i18n.t("editor:toasts.rendererError"));
    }, []);

    const handleInit = useCallback((instance: FlowInstance) => {
      rfInstanceRef.current = instance;
      setRfInstance(instance);
    }, [setRfInstance]);

    // Menu, control and shortcut operations for the canvas. Settings are
    // read at call time so this object stays stable between renders.
    // Renaming from the canvas follows the sidebar's rules: a name is needed, and it must be unique.
    const handleTableRename = useCallback((id: string, rawName: string) => {
      const { diagramsMap: latestDiagramsMap, selectedDiagramId: latestSelectedDiagramId } = useStore.getState();
      if (latestSelectedDiagramId === null) return;
      const tables = (latestDiagramsMap.get(latestSelectedDiagramId)?.data.nodes ?? []).filter((node) => !node.data.isDeleted);
      const table = tables.find((node) => node.id === id);
      if (!table) return;
      const name = rawName.trim();
      if (!name) {
        showError(i18n.t("schema:tables.nameEmpty"));
        return;
      }
      if (name === table.data.label) return;
      if (tables.some((node) => node.id !== id && node.data.label === name)) {
        showError(i18n.t("schema:tables.nameTaken"));
        return;
      }
      updateNode({ ...table, data: { ...table.data, label: name } });
    }, [updateNode]);

    const canvasActions = useMemo((): GpuDiagramActions => ({
      copyTables: handleTableCopy,
      deleteNodes: (ids) => {
        deleteNodes(ids);
        if (ids.length) showUndoable(i18n.t("editor:toasts.deleted", { count: ids.length }), undo);
      },
      deleteEdge: (id) => {
        if (isReferenceEdgeId(id)) setFieldReference(id, null);
        else if (isSubcollectionEdgeId(id)) return;
        else useStore.getState().deleteEdge(id);
      },
      updateNote: handleNoteUpdate,
      updateZone: handleZoneUpdate,
      renameTable: handleTableRename,
      createTableAt: onCreateTableAtPosition,
      createNoteAt: onCreateNoteAtPosition,
      createZoneAt: onCreateZoneAtPosition,
      paste: pasteNodes,
      connect: onConnect,
      reconnect: onReconnect,
      connectionProblem,
      setHoveredEdge: setHoveredEdgeId,
      addDrawing: (drawing) => {
        const state = useStore.getState();
        const active = state.selectedDiagramId === null ? undefined : state.diagramsMap.get(state.selectedDiagramId);
        if (!active || active.data.isLocked) return;
        if (isNodeInLockedZone(drawing, active.data.zones ?? [])) {
          showError(i18n.t("editor:canvas.drawing.zoneLocked"));
          return;
        }
        addNode(drawing);
      },
      setEdgeRoute: (edgeId, route) => {
        if (isReferenceEdgeId(edgeId)) {
          setReferenceRoute(edgeId, route);
          return;
        }
        if (isSubcollectionEdgeId(edgeId)) return;
        const state = useStore.getState();
        const active = state.selectedDiagramId === null ? undefined : state.diagramsMap.get(state.selectedDiagramId);
        const edge = active?.data.edges.find((candidate) => candidate.id === edgeId);
        if (!edge || active?.data.isLocked) return;
        const data: EdgeData = { relationship: relationshipTypes[1]?.value || DbRelationship.ONE_TO_MANY, ...withoutRoute(edge.data ?? {}), ...route };
        state.updateEdge({ ...edge, data });
      },
      openAddRelationship: () => setIsAddRelationshipDialogOpen(true),
      embedReference: (tableId, columnId) => {
        embedFieldReference(tableId, columnId);
      },
      extractToCollection: (tableId, columnId) => {
        extractFieldToCollection(tableId, columnId);
      },
      addSubcollection: (tableId) => {
        const id = addSubcollection(tableId);
        if (id) useStore.getState().setSelectedNodeId(id);
      },
      setFieldReference: (tableId, columnId, target) =>
        setFieldReference({ tableId, columnId }, target ? { tableId: target.tableId, columnId: target.columnId } : null),
      toggleFieldCollapsed: (tableId, columnId) => {
        // Folding sub-fields is view state, so it is allowed on a locked diagram (like the viewport).
        const state = useStore.getState();
        const active = state.selectedDiagramId === null ? undefined : state.diagramsMap.get(state.selectedDiagramId);
        const table = active?.data.nodes.find((candidate) => candidate.id === tableId);
        if (!table) return;
        const columns = table.data.columns.map((column) =>
          column.id === columnId ? { ...column, isCollapsed: !column.isCollapsed } : column,
        );
        state.updateNode({ ...table, data: { ...table.data, columns } });
      },
      toggleLock,
      toggleSnapToGrid: () => {
        const { settings: latest, updateSettings: update } = useStore.getState();
        update({ snapToGrid: !latest.snapToGrid });
      },
      toggleFreePanning: () => {
        const { settings: latest, updateSettings: update } = useStore.getState();
        update({ enableFreePanning: !latest.enableFreePanning });
      },
      toggleMinimap: () => {
        const { settings: latest, updateSettings: update } = useStore.getState();
        update({ showMinimap: !latest.showMinimap });
      },
      reorganize: handleReorganizeClick,
      openSidebar: onOpenSidebar,
    }), [
      handleTableRename, handleTableCopy, deleteNodes, handleNoteUpdate, handleZoneUpdate, onCreateTableAtPosition,
      onCreateNoteAtPosition, onCreateZoneAtPosition, addNode, pasteNodes, setIsAddRelationshipDialogOpen,
      toggleLock, handleReorganizeClick, onConnect, onReconnect, connectionProblem, onOpenSidebar,
    ]);

    return (
      <div className="relative w-full h-full" data-tour="editor-canvas">
        <GpuDiagramCanvas
          diagramId={selectedDiagramId}
          nodes={combinedNodes}
          edges={processedEdges}
          selectedNodeId={selectedNodeId}
          selectedEdgeId={selectedEdgeId}
          isLocked={isLocked}
          allowManualRelationships={dialect.manualRelationships}
          fieldReferences={dialect.fieldReferences}
          subcollections={!!dialect.document?.subcollections}
          entityLabel={entityLabel(diagram?.dbType)}
          panOnDrag={settings.enableFreePanning || isSpacePressed}
          selectionOnDrag={!isSpacePressed}
          snapToGrid={settings.snapToGrid}
          freePanning={settings.enableFreePanning}
          showStats={settings.showRendererStats}
          showMinimap={settings.showMinimap}
          canvasBackground={settings.canvasBackground}
          routeAroundTables={settings.routeAroundTables}
          spaceParallelLines={settings.spaceParallelLines}
          penColor={settings.penColor}
          penWidth={settings.penWidth}
          onPenChange={handlePenChange}
          clipboardCount={clipboard?.length || 0}
          defaultViewport={settings.rememberLastPosition ? usableViewport(diagram?.data.viewport) : undefined}
          actions={canvasActions}
          onInit={handleInit}
          onRendererError={handleRendererError}
          onRendererFallback={handleRendererFallback}
          onNodesChange={onNodesChange}
          onSelectNode={setSelectedNodeId}
          onSelectEdge={(edgeId) => {
            // A subcollection's parent link opens the subcollection itself.
            if (edgeId && isSubcollectionEdgeId(edgeId)) setSelectedNodeId(subcollectionChildId(edgeId));
            else setSelectedEdgeId(edgeId);
          }}
          onViewportChange={handleCanvasViewportChange}
          onPointerMove={setLastCursorPosition}
          isSpacePressed={isSpacePressed}
          onDrawingChange={setIsDrawing}
        />
        {diagram && visibleNodes.length === 0 && notes.length === 0 && zones.length === 0 && drawings.length === 0 && !isDrawing && (
          <EmptyCanvasOverlay
            entity={entityLabel(diagram.dbType).toLowerCase()}
            isLocked={isLocked}
            onAddTable={() => {
              const rect = getCanvasDimensions();
              const viewport = rfInstanceRef.current?.getViewport() ?? { x: 0, y: 0, zoom: 1 };
              onCreateTableAtPosition({ x: (rect.width / 2 - viewport.x) / viewport.zoom, y: (rect.height / 2 - viewport.y) / viewport.zoom });
            }}
            onOpenDbml={
              dialect.exportFormats.includes("dbml")
                ? () => {
                    // Open the sidebar first: on phones its slide-in panel mounts a new sidebar,
                    // which must exist before the tab request (or the hidden desktop copy takes it).
                    onRevealSidebar();
                    window.setTimeout(() => {
                      useStore.setState((s) => ({ editorSidebarNavigateTargetTab: "dbml", editorSidebarNavigateToken: s.editorSidebarNavigateToken + 1 }));
                    }, 120);
                  }
                : undefined
            }
            onAskAi={() => useStore.getState().setAiChatPanelOpen(true)}
          />
        )}
        <ReorganizeWarningDialog
          open={isReorganizeDialogOpen}
          onOpenChange={setIsReorganizeDialogOpen}
          onConfirm={handleReorganizeConfirm}
          onCancel={handleReorganizeCancel}
          zones={zones}
          nodes={visibleNodes}
        />
      </div>
    );
  }
);

export default DiagramEditor;
