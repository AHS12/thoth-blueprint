import { EditNoteDialog } from "@/components/EditNoteDialog";
import { EditZoneDialog } from "@/components/EditZoneDialog";
import { ColumnTooltipBody, TableInfoPopoverBody } from "@/components/TableNodeParts";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { isContainerField } from "@/lib/document/fields";
import { canHoldReference, referenceTargets, type ReferenceTarget } from "@/lib/document/references";
import {
  PopoverWithArrow,
  PopoverWithArrowContent,
  PopoverWithArrowTrigger,
} from "@/components/ui/popover-with-arrow";
import { ThothFlow, ViewportPortal } from "thoth-flow/react";
import {
  strokeRenderer,
  strokeToNode,
  type Connection,
  type DrawingOptions,
  type EdgeSpacing,
  type EdgeControlDrag,
  type ConnectionLineStyle,
  type FinalConnectionState,
  type FlowEdge,
  type FlowInstance,
  type FlowNode,
  type FrameStats,
  type MiniMapOptions,
  type NodeChange,
  type NodeHoverInfo,
  type RGBA,
  type SelectionParams,
  type Rect,
  type Stroke,
  type StrokeNode,
  type Viewport,
  type XY,
} from "thoth-flow";
import { dragBend, dropBend, hasRoute, usableBends, type BendEdit } from "@/lib/edgeBends";
import { useUiRequest, useUiStore } from "@/store/uiStore";
import { type AppDrawingNode, type AppNode, type CanvasBackground, type Column, type CombinedNode, type NoteNodeData, type ProcessedEdge, type ProcessedNode, type ZoneNodeData } from "@/lib/types";
import { colors } from "@/lib/constants";
import { isNodeInsideZone } from "@/lib/utils";
import { showError } from "@/utils/toast";
import { i18n as i18nInstance } from "@/i18n";
import { useTranslation } from "react-i18next";
import { useStore } from "@/store/store";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clipboard,
  Copy,
  Crosshair,
  Layers,
  Link2,
  Split,
  Unlink,
  GitCommitHorizontal,
  LayoutGrid,
  Lock,
  Magnet,
  Map as MapIcon,
  Maximize,
  Minus,
  MoreHorizontal,
  Move,
  Pen,
  Pencil,
  Plus,
  Spline,
  Sparkles,
  SquareDashed,
  StickyNote,
  Trash2,
  Unlock,
  FolderTree,
} from "lucide-react";
import { useTheme } from "next-themes";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  canvasBackgroundPattern,
  createDiagramRenderers,
  GRID_GAP,
  inkColor,
  readDiagramTheme,
  tableChipColor,
  TABLE_MENU_BUTTON,
  type BendControlId,
  type ColumnHighlights,
  type EdgeLabelScene,
} from "./diagramRenderers";
import { DrawingBar, type DrawingTool } from "./DrawingBar";
import { layDrawing } from "./drawingLayers";

/** Editor operations the canvas triggers from its menus, controls and gestures. */
export interface GpuDiagramActions {
  copyTables: (ids: string[]) => void;
  deleteNodes: (ids: string[]) => void;
  deleteEdge: (id: string) => void;
  updateNote: (id: string, data: Partial<NoteNodeData>) => void;
  updateZone: (id: string, data: Partial<ZoneNodeData>) => void;
  /** Renames a table or collection; shows why when the name is empty or already used. */
  renameTable: (id: string, name: string) => void;
  createTableAt: (position: XY) => void;
  createNoteAt: (position: XY) => void;
  createZoneAt: (position: XY) => void;
  paste: (position: XY) => void;
  connect: (connection: Connection) => void;
  /** Moves one end of a relationship to another column. */
  reconnect: (edgeId: string, connection: Connection) => void;
  /** Why two columns can't be connected (`edgeId`: the relationship being moved), or null. */
  connectionProblem: (connection: Connection, edgeId?: string) => string | null;
  /** Replaces what the user changed about a line's route; `{}` goes back to the automatic one. */
  setEdgeRoute: (edgeId: string, route: { centerX?: number; centerY?: number; bends?: XY[] }) => void;
  addDrawing: (drawing: AppDrawingNode) => void;
  setHoveredEdge: (edgeId: string | null) => void;
  openAddRelationship: () => void;
  /** MongoDB: points a field at another collection's field, or clears it with `null`. */
  setFieldReference: (tableId: string, columnId: string, target: ReferenceTarget | null) => void;
  /** MongoDB: replace a reference with an embedded copy of its target's fields. */
  embedReference: (tableId: string, columnId: string) => void;
  /** MongoDB: move an embedded Object / Array-of-Object field into its own collection. */
  extractToCollection: (tableId: string, columnId: string) => void;
  /** Folds or unfolds the sub-fields of a MongoDB Object / Array-of-Object field. */
  toggleFieldCollapsed: (tableId: string, columnId: string) => void;
  /** Firestore: creates a subcollection under a collection. */
  addSubcollection: (tableId: string) => void;
  toggleLock: () => void;
  toggleSnapToGrid: () => void;
  toggleFreePanning: () => void;
  toggleMinimap: () => void;
  reorganize: () => void;
  openSidebar: () => void;
}

interface GpuDiagramCanvasProps {
  diagramId: number | null;
  nodes: ProcessedNode[];
  edges: ProcessedEdge[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  isLocked: boolean;
  /** Dragging between columns creates a relationship (off for MongoDB, where fields own references). */
  allowManualRelationships: boolean;
  /** "Table" or "Collection", for menu labels. */
  entityLabel: string;
  /** MongoDB: fields own references, edited from the field's context menu. */
  fieldReferences: boolean;
  /** Firestore: collections can hold subcollections. */
  subcollections?: boolean;
  panOnDrag: boolean;
  selectionOnDrag: boolean;
  snapToGrid: boolean;
  freePanning: boolean;
  showStats: boolean;
  showMinimap: boolean;
  canvasBackground: CanvasBackground;
  routeAroundTables: boolean;
  spaceParallelLines: boolean;
  penColor: string;
  penWidth: number;
  onPenChange: (pen: { penColor?: string; penWidth?: number }) => void;
  /** Space is held to pan, so the pen rests. */
  isSpacePressed: boolean;
  onDrawingChange: (drawing: boolean) => void;
  clipboardCount: number;
  defaultViewport?: Viewport | undefined;
  actions: GpuDiagramActions;
  onInit: (instance: FlowInstance) => void;
  /** Nothing can draw: neither WebGL2 nor the Canvas 2D fallback started. */
  onRendererError: (error: Error) => void;
  /** No usable GPU: Thoth Flow switched to its Canvas 2D renderer and keeps working. */
  onRendererFallback: (error: Error) => void;
  /** Position, size and selection changes, in Thoth Flow's (XY Flow-shaped) change format. */
  onNodesChange: (changes: NodeChange[]) => void;
  onSelectNode: (id: string | null) => void;
  onSelectEdge: (id: string | null) => void;
  onViewportChange: (viewport: Viewport) => void;
  onPointerMove: (client: XY) => void;
}

interface MenuTarget {
  flow: XY;
  node: FlowNode | null;
  edge: FlowEdge | null;
  /** Part of the node that was right-clicked (`column:<id>`, `chevron:<id>`, `header`). */
  region?: string | null;
}

const TABLE_WIDTH = 288;
/** A zone "fills the view" when it covers at least this share of the canvas. */
const ZONE_COVERS_VIEW = 0.85;
const NO_ZONES: ReadonlySet<string> = new Set();
const SNAP_GRID = [GRID_GAP, GRID_GAP] as const;
/** The line drawn while connecting: the highlight blue, dashed, red over a column it can't join. */
const CONNECTION_LINE: ConnectionLineStyle = {
  stroke: colors.HIGHLIGHT,
  strokeWidth: 2,
  strokeDasharray: [6, 4],
  invalidStroke: "#ef4444",
};
/** Space kept between a relationship line and the tables it passes, and between lines joining the same tables. */
const TABLE_CLEARANCE = 18;
const PARALLEL_GAP = 18;
const ERASER_SIZE = 20;
/** Thoth Flow's own minimap colour for nodes without one (notes and zones). */
const MINIMAP_NODE = "rgb(148, 163, 184)";
const TOOLTIP_DELAY_MS = 200;
const HOVER_LINGER_MS = 120;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

const cssColor = (c: RGBA, alpha = c[3]) =>
  `rgba(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)}, ${alpha})`;

/**
 * The diagram canvas, drawn by Thoth Flow: WebGL2 on the GPU, with Thoth
 * Flow's own Canvas 2D fallback on devices without one. It renders the store
 * data and handles gestures, menus and controls; column editing happens in
 * the sidebar.
 */
export default function GpuDiagramCanvas({
  diagramId,
  nodes,
  edges,
  selectedNodeId,
  selectedEdgeId,
  isLocked,
  allowManualRelationships,
  entityLabel,
  fieldReferences,
  subcollections = false,
  panOnDrag,
  selectionOnDrag,
  snapToGrid,
  freePanning,
  showStats,
  showMinimap,
  canvasBackground,
  routeAroundTables,
  spaceParallelLines,
  penColor,
  penWidth,
  onPenChange,
  isSpacePressed,
  onDrawingChange,
  clipboardCount,
  defaultViewport,
  actions,
  onInit,
  onRendererError,
  onRendererFallback,
  onNodesChange,
  onSelectNode,
  onSelectEdge,
  onViewportChange,
  onPointerMove,
}: GpuDiagramCanvasProps) {
  const { resolvedTheme } = useTheme();
  const { t, i18n } = useTranslation(["editor", "schema"]);
  // `entityLabel` is the dialect's English noun ("Table" / "Collection"); the menus pick their own wording.
  const isCollection = entityLabel.toLowerCase() === "collection";
  const flowRef = useRef<FlowInstance | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const statsRef = useRef<HTMLSpanElement | null>(null);
  const lastStatsPaint = useRef(0);
  const [menuTarget, setMenuTarget] = useState<MenuTarget | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingZoneId, setEditingZoneId] = useState<string | null>(null);
  // Text being edited in place on the canvas: a table's name, a zone's name or a note.
  const [inlineEdit, setInlineEdit] = useState<{ id: string; kind: "table" | "note" | "zone" } | null>(null);
  const focusAiChatForTableNode = useStore((state) => state.focusAiChatForTableNode);

  const nodesById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const edgesRef = useRef(edges);
  edgesRef.current = edges;

  // ---- Theme. The CSS variables only change once next-themes has put the
  // class on <html>, which happens after this component renders, so watch it.
  const [theme, setTheme] = useState(readDiagramTheme);
  useEffect(() => {
    setTheme(readDiagramTheme());
    const observer = new MutationObserver(() => setTheme(readDiagramTheme()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    return () => observer.disconnect();
  }, [resolvedTheme]);

  // Columns at either end of the selected relationship get a tinted row.
  const highlights = useRef<ColumnHighlights>({ current: new Map() }).current;
  // Edge labels keep off tables and notes, not drawings (read live from Thoth Flow, so a dragged table
  // counts where it is now) and off each other.
  const labelScene = useRef<EdgeLabelScene>({
    overlapsNode: (rect) =>
      flowRef.current?.getIntersectingNodes(rect, true).some((node) => node.type === "table" || node.type === "note") ?? false,
    placed: new Map(),
  }).current;
  // New edge objects are recorded again from scratch, so start their label layout afresh.
  useLayoutEffect(() => {
    labelScene.placed.clear();
  }, [edges, labelScene]);
  const renderers = useMemo(
    // A new language builds new renderers, so the badges the canvas draws are redrawn in it.
    () => createDiagramRenderers(theme, highlights, labelScene, i18n.language),
    [theme, highlights, labelScene, i18n.language],
  );
  const background = useMemo(
    () => canvasBackgroundPattern(canvasBackground, theme),
    [canvasBackground, theme],
  );
  const hasDrawings = useMemo(() => nodes.some((node) => node.type === "drawing"), [nodes]);
  // Placed top-right: the schema assistant button sits in the bottom-right corner.
  const minimap = useMemo((): MiniMapOptions | false => {
    if (!showMinimap) return false;
    return {
      position: "top-right",
      backgroundColor: cssColor(theme.card),
      borderColor: cssColor(theme.border),
      maskColor: theme.dark ? "rgba(0, 0, 0, 0.35)" : "rgba(100, 116, 139, 0.16)",
      maskStrokeColor: cssColor(theme.primary, 0.85),
      ariaLabel: t("canvas.minimapLabel"),
      // A drawing would show as a filled block, so it is left out. The others keep their usual colours.
      ...(hasDrawings
        ? {
            nodeColor: (node: FlowNode) => {
              if (node.type === "drawing" || node.type === "ink") return "transparent";
              return node.type === "table" ? cssColor(tableChipColor(node as AppNode, node.id === useStore.getState().selectedNodeId)) : MINIMAP_NODE;
            },
          }
        : {}),
    };
  }, [showMinimap, theme, hasDrawings, t]);
  useEffect(() => {
    const next = new Map<string, string>();
    const edge = selectedEdgeId ? edgesRef.current.find((candidate) => candidate.id === selectedEdgeId) : undefined;
    const columnOf = (handle: string | null | undefined) => handle?.replace(/-(left|right)-(source|target)$/, "") ?? "";
    if (edge) {
      next.set(edge.source, columnOf(edge.sourceHandle));
      next.set(edge.target, columnOf(edge.targetHandle));
    }
    highlights.current = next;
    // The engine re-reads the highlights on its next frame; ask it to draw one.
    flowRef.current?.redraw();
    // `edges` too: moving an end of the selected relationship keeps its id but changes its columns.
  }, [selectedEdgeId, edges, highlights]);

  // ---- Selection. The canvas owns the selection (so multi-select never
  // rewrites 5,000 nodes); the store only tracks a single table or edge.
  const handleSelectionChange = useCallback(
    ({ nodes: selectedNodes, edges: selectedEdges }: SelectionParams) => {
      const only = selectedNodes.length === 1 && selectedEdges.length === 0 ? selectedNodes[0] : undefined;
      if (only?.type === "table") {
        onSelectNode(only.id);
        onSelectEdge(null);
      } else if (selectedEdges.length === 1 && selectedNodes.length === 0 && selectedEdges[0]) {
        onSelectEdge(selectedEdges[0].id);
        onSelectNode(null);
      } else {
        onSelectNode(null);
        onSelectEdge(null);
      }
    },
    [onSelectNode, onSelectEdge],
  );

  // Selection made elsewhere (sidebar, AI, delete) flows back into the canvas.
  useEffect(() => {
    const flow = flowRef.current;
    if (!flow) return;
    const current = flow.getSelection();
    if (selectedNodeId) {
      if (!(current.nodes.length === 1 && current.nodes[0] === selectedNodeId && current.edges.length === 0)) {
        flow.setSelection({ nodes: [selectedNodeId] });
      }
    } else if (selectedEdgeId) {
      if (!(current.edges.length === 1 && current.edges[0] === selectedEdgeId && current.nodes.length === 0)) {
        flow.setSelection({ edges: [selectedEdgeId] });
      }
    } else {
      // The store was cleared. Drop what it was tracking, but keep selections
      // it never knew about (several nodes, a note, a zone).
      const first = current.nodes[0];
      const singleTable = current.nodes.length === 1 && current.edges.length === 0 && first !== undefined && flow.getNode(first)?.type === "table";
      const singleEdge = current.edges.length === 1 && current.nodes.length === 0;
      if (singleTable || singleEdge) flow.setSelection({});
    }
  }, [selectedNodeId, selectedEdgeId]);

  // ---- Connecting and moving relationship ends. The canvas asks while the line is
  // dragged, so a rejected column shows red; a drop there explains why.
  const reconnectingEdge = useRef<string | undefined>(undefined);
  const lastRejection = useRef<string | null>(null);
  const isValidConnection = useCallback(
    (connection: Connection) => {
      lastRejection.current = actions.connectionProblem(connection, reconnectingEdge.current);
      return lastRejection.current === null;
    },
    [actions],
  );
  const explainRejectedDrop = useCallback((state: FinalConnectionState) => {
    if (!state.isValid && state.toHandle && lastRejection.current) showError(i18nInstance.t("editor:connection.cannotConnect", { problem: lastRejection.current }));
    lastRejection.current = null;
  }, []);
  const handleConnectEnd = useCallback(
    (_event: MouseEvent | KeyboardEvent, state: FinalConnectionState) => explainRejectedDrop(state),
    [explainRejectedDrop],
  );
  const handleReconnectStart = useCallback((_event: MouseEvent, edge: FlowEdge) => {
    reconnectingEdge.current = edge.id;
  }, []);
  const handleReconnect = useCallback(
    (oldEdge: FlowEdge, connection: Connection) => actions.reconnect(oldEdge.id, connection),
    [actions],
  );
  const handleReconnectEnd = useCallback(
    (_event: MouseEvent, _edge: FlowEdge, _handleType: "source" | "target", state: FinalConnectionState) => {
      reconnectingEdge.current = undefined;
      explainRejectedDrop(state);
    },
    [explainRejectedDrop],
  );

  // ---- Delete key, as React Flow's deleteKeyCode did.
  useEffect(() => {
    if (isLocked) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Delete" || isTypingTarget(event.target)) return;
      const selection = flowRef.current?.getSelection();
      if (!selection) return;
      // The canvas's own nodes (ink drawn again on a card) aren't in the diagram.
      const nodeIds = selection.nodes.filter((id) => nodesRef.current.some((node) => node.id === id));
      if (nodeIds.length) actions.deleteNodes(nodeIds);
      for (const id of selection.edges) actions.deleteEdge(id);
      if (selection.nodes.length || selection.edges.length) flowRef.current?.setSelection({});
      onSelectNode(null);
      onSelectEdge(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isLocked, actions, onSelectNode, onSelectEdge]);

  const [isDragging, setIsDragging] = useState(false);
  const [isMovingDrawings, setIsMovingDrawings] = useState(false);

  // ---- Dragging a zone carries the tables, notes and drawings inside it.
  const zoneDrag = useRef<{ zoneId: string; start: XY; children: { id: string; start: XY }[] } | null>(null);
  const handleNodeDragStart = useCallback((_: MouseEvent, node: FlowNode, dragged: FlowNode[]) => {
    // The hover button and tooltip are anchored to the node's stored position,
    // which only changes when the drag ends; hide them while it moves.
    setIsDragging(true);
    setIsMovingDrawings([node, ...dragged].some((item) => item.type === "drawing" || item.type === "zone"));
    setPopoverNodeId(null);
    zoneDrag.current = null;
    if (node.type !== "zone") return;
    const zone = nodesRef.current.find((candidate) => candidate.id === node.id);
    if (!zone || zone.type !== "zone") return;
    const alreadyMoving = new Set(dragged.map((item) => item.id));
    const children = nodesRef.current
      .filter((candidate) => candidate.type !== "zone" && !alreadyMoving.has(candidate.id))
      .filter((candidate) => isNodeInsideZone(candidate as CombinedNode, zone))
      .map((candidate) => ({ id: candidate.id, start: { ...candidate.position } }));
    zoneDrag.current = { zoneId: node.id, start: { ...zone.position }, children };
  }, []);

  const zoneChildPositions = (node: FlowNode): Map<string, XY> | null => {
    const drag = zoneDrag.current;
    if (!drag || drag.zoneId !== node.id) return null;
    const dx = node.position.x - drag.start.x;
    const dy = node.position.y - drag.start.y;
    return new Map(drag.children.map((child) => [child.id, { x: child.start.x + dx, y: child.start.y + dy }]));
  };

  const handleNodeDrag = useCallback((_: MouseEvent, node: FlowNode) => {
    const positions = zoneChildPositions(node);
    if (positions) flowRef.current?.setNodePositionOverrides(positions);
  }, []);

  const handleNodeDragStop = useCallback(
    (_: MouseEvent, node: FlowNode) => {
      setIsDragging(false);
      setIsMovingDrawings(false);
      const positions = zoneChildPositions(node);
      zoneDrag.current = null;
      if (!positions || positions.size === 0) return;
      onNodesChange([...positions].map(([id, position]) => ({ id, type: "position", position, dragging: false })));
    },
    [onNodesChange],
  );

  // ---- Dragging a dot of a selected relationship: move a bend, add one, or move the middle run.
  const edgeDrag = useRef<{ x: number; y: number } | null>(null);
  const bendDrag = useRef<BendEdit | null>(null);
  const handleEdgeControlDrag = useCallback(
    (drag: EdgeControlDrag) => {
      if (drag.phase === "start") {
        bendDrag.current = renderers.bendEdit(drag.edge, drag.controlId);
        if (bendDrag.current) return;
        const data = drag.edge.data as { centerX?: number; centerY?: number } | undefined;
        edgeDrag.current = { x: data?.centerX ?? drag.labelX, y: data?.centerY ?? drag.labelY };
        return;
      }
      if (bendDrag.current) {
        const ended = drag.phase === "end";
        const bends = (ended ? dropBend : dragBend)(bendDrag.current, { x: drag.x, y: drag.y });
        actions.setEdgeRoute(drag.edge.id, bends.length > 0 ? { bends } : {});
        if (ended) bendDrag.current = null;
        return;
      }
      const origin = edgeDrag.current;
      // The handle moves the bend along one axis only, so it stays on the line (see `controlPoints`).
      const sideways = (drag.controlId as BendControlId) === "bend-x";
      if (origin) actions.setEdgeRoute(drag.edge.id, { centerX: origin.x + (sideways ? drag.dx : 0), centerY: origin.y + (sideways ? 0 : drag.dy) });
      if (drag.phase === "end") edgeDrag.current = null;
    },
    [actions, renderers],
  );

  const edgeSpacing = useMemo(
    (): EdgeSpacing => ({ parallel: spaceParallelLines ? PARALLEL_GAP : 0, nodeClearance: routeAroundTables ? TABLE_CLEARANCE : 0 }),
    [spaceParallelLines, routeAroundTables],
  );

  // ---- Drawing with the pen, and erasing what was drawn.
  const [drawingTool, setDrawingTool] = useState<DrawingTool | null>(null);
  const chooseTool = useCallback(
    (tool: DrawingTool | null) => {
      setDrawingTool(tool);
      if (tool) {
        flowRef.current?.setSelection({});
        onSelectNode(null);
        onSelectEdge(null);
      }
    },
    [onSelectNode, onSelectEdge],
  );
  useUiRequest(["editor.draw", "editor.erase"], (request) => {
    if (!isLocked) chooseTool(request === "editor.erase" ? "eraser" : "pen");
  });
  // Locking the diagram or opening another one puts the pen down.
  useEffect(() => setDrawingTool(null), [isLocked, diagramId]);
  useEffect(() => onDrawingChange(drawingTool !== null), [drawingTool, onDrawingChange]);
  useEffect(() => {
    if (!drawingTool) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !isTypingTarget(event.target)) setDrawingTool(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawingTool]);
  const drawing = useMemo((): DrawingOptions | null => {
    if (!drawingTool || isSpacePressed) return null;
    return { tool: drawingTool, color: inkColor(penColor, theme), width: penWidth, eraserSize: ERASER_SIZE };
  }, [drawingTool, isSpacePressed, penColor, penWidth, theme]);
  const handleDraw = useCallback(
    (stroke: Stroke) => {
      const { id, position, width, height, data } = strokeToNode(stroke);
      // The colour is stored as it was chosen, so "ink" keeps following the theme.
      actions.addDrawing({ id: id.replace(/^stroke-/, "drawing-"), type: "drawing", position, ...(width && height ? { width, height } : {}), data: { ...data, color: penColor } });
    },
    [actions, penColor],
  );

  // ---- Hover UI: the table's "more" button and the column tooltip are real
  // HTML laid over the canvas, shown only for the table under the pointer.
  const [hover, setHover] = useState<{ nodeId: string; region: string | null } | null>(null);
  const [popoverNodeId, setPopoverNodeId] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<{ column: Column; left: number; top: number } | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tooltipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTooltip = useCallback(() => {
    if (tooltipTimer.current) clearTimeout(tooltipTimer.current);
    tooltipTimer.current = null;
    setTooltip(null);
  }, []);

  const handleNodeHover = useCallback(
    (_: MouseEvent, node: FlowNode, info: NodeHoverInfo) => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
      setHover((previous) => (previous?.nodeId === node.id && previous.region === info.region ? previous : { nodeId: node.id, region: info.region }));
    },
    [],
  );

  const handleNodeLeave = useCallback(() => {
    // Linger briefly so the pointer can travel onto the overlay button.
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHover(null), HOVER_LINGER_MS);
  }, []);

  // A tooltip placed before a drag would come back at the node's old position.
  useEffect(() => {
    if (isDragging) clearTooltip();
  }, [isDragging, clearTooltip]);

  const hoveredTable = hover ? nodesById.get(hover.nodeId) : undefined;
  const hoveredRegion = hover?.region ?? null;
  useEffect(() => {
    clearTooltip();
    if (hoveredTable?.type !== "table" || !hoveredRegion?.startsWith("column:")) return;
    const columnId = hoveredRegion.slice("column:".length);
    const table = hoveredTable as AppNode;
    const index = table.data.columns.findIndex((column) => column.id === columnId);
    const column = table.data.columns[index];
    if (!column) return;
    tooltipTimer.current = setTimeout(() => {
      const flow = flowRef.current;
      const container = containerRef.current?.getBoundingClientRect();
      if (!flow || !container) return;
      const rowTop = renderers.tableLayout(table).rowTops[index] ?? 0;
      const anchor = flow.flowToScreenPosition({ x: table.position.x + TABLE_WIDTH, y: table.position.y + rowTop });
      setTooltip({ column, left: anchor.x - container.left + 8, top: anchor.y - container.top });
    }, TOOLTIP_DELAY_MS);
    return clearTooltip;
  }, [hoveredTable, hoveredRegion, renderers, clearTooltip]);

  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    if (tooltipTimer.current) clearTimeout(tooltipTimer.current);
  }, []);

  const menuButtonNode = (popoverNodeId ? nodesById.get(popoverNodeId) : undefined) ?? (hoveredTable?.type === "table" ? hoveredTable : undefined);
  let menuButton: ReactNode = null;
  if (menuButtonNode?.type === "table" && !isDragging) {
    const table = menuButtonNode as AppNode;
    const layout = renderers.tableLayout(table);
    const isOpen = popoverNodeId === table.id;
    menuButton = (
      <ViewportPortal>
        <div
          className="absolute pointer-events-auto"
          style={{
            left: table.position.x + TABLE_WIDTH - layout.inset - 4 - TABLE_MENU_BUTTON,
            top: table.position.y + (layout.inset + layout.contentTop) / 2 - TABLE_MENU_BUTTON / 2,
          }}
          onMouseEnter={() => {
            if (hoverTimer.current) clearTimeout(hoverTimer.current);
            hoverTimer.current = null;
          }}
          onMouseLeave={handleNodeLeave}
        >
          <PopoverWithArrow open={isOpen} onOpenChange={(open) => setPopoverNodeId(open ? table.id : null)}>
            <PopoverWithArrowTrigger asChild>
              <Button variant="ghost" size="icon" className="h-6 w-6" aria-label={t("canvas.tableDetails")}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </PopoverWithArrowTrigger>
            <PopoverWithArrowContent side="top" align="center" className="z-[10000]">
              <TableInfoPopoverBody
                data={table.data}
                onCopy={() => {
                  actions.copyTables([table.id]);
                  setPopoverNodeId(null);
                }}
                onDelete={() => {
                  actions.deleteNodes([table.id]);
                  setPopoverNodeId(null);
                }}
              />
            </PopoverWithArrowContent>
          </PopoverWithArrow>
        </div>
      </ViewportPortal>
    );
  }

  // ---- Stats readout (optional).
  const pendingStats = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleFrame = useCallback((stats: FrameStats) => {
    const paint = () => {
      pendingStats.current = null;
      lastStatsPaint.current = performance.now();
      if (!statsRef.current) return;
      statsRef.current.textContent =
        `${stats.visibleNodes.toLocaleString()} / ${stats.totalNodes.toLocaleString()} nodes · ` +
        `${stats.instances.toLocaleString()} quads · ${stats.drawCalls.toLocaleString()} draws · ${stats.frameMs.toFixed(1)} ms`;
    };
    // Throttle DOM writes, but always show the numbers of the last frame.
    if (pendingStats.current) clearTimeout(pendingStats.current);
    if (performance.now() - lastStatsPaint.current >= 250) paint();
    else pendingStats.current = setTimeout(paint, 250);
  }, []);
  useEffect(() => () => {
    if (pendingStats.current) clearTimeout(pendingStats.current);
  }, []);

  // ---- Context menu and edit dialogs.
  const openMenu = useCallback((event: MouseEvent, node: FlowNode | null, edge: FlowEdge | null, region: string | null = null) => {
    const flow = flowRef.current?.screenToFlowPosition({ x: event.clientX, y: event.clientY }) ?? { x: 0, y: 0 };
    setMenuTarget({ flow, node, edge, region });
  }, []);
  const handleNodeContextMenu = useCallback(
    (event: MouseEvent, node: FlowNode, info?: NodeHoverInfo) => openMenu(event, node, null, info?.region ?? null),
    [openMenu],
  );
  const handleEdgeContextMenu = useCallback((event: MouseEvent, edge: FlowEdge) => openMenu(event, null, edge), [openMenu]);
  const handlePaneContextMenu = useCallback((event: MouseEvent) => openMenu(event, null, null), [openMenu]);

  const handleNodeClick = useCallback(
    (_: MouseEvent, node: FlowNode, info: NodeHoverInfo) => {
      if (node.type === "table" && info.region?.startsWith("chevron:")) {
        actions.toggleFieldCollapsed(node.id, info.region.slice("chevron:".length));
      }
    },
    [actions],
  );

  // Double-click edits text where it is drawn. The dialogs stay on the right-click menu (a zone's colour lives there).
  const handleNodeDoubleClick = useCallback(
    (_: MouseEvent, node: FlowNode, info?: NodeHoverInfo) => {
      if (isLocked) return;
      if (node.type === "note") setInlineEdit({ id: node.id, kind: "note" });
      else if (node.type === "zone" && !node.data["isLocked"]) setInlineEdit({ id: node.id, kind: "zone" });
      else if (node.type === "table" && info?.region === "header" && node.draggable !== false) {
        // A title that is not the table's own name (a Firestore subcollection path) is not edited here.
        const hints = node.data["renderHints"] as { title?: string } | undefined;
        if (!hints?.title) setInlineEdit({ id: node.id, kind: "table" });
      }
    },
    [isLocked],
  );

  const menuNode = menuTarget?.node ? nodesById.get(menuTarget.node.id) : undefined;
  const menuPosition = menuTarget?.flow;
  const editingNote = editingNoteId ? nodesById.get(editingNoteId) : undefined;
  const editingZone = editingZoneId ? nodesById.get(editingZoneId) : undefined;
  const zoneNames = useMemo(() => nodes.flatMap((node) => (node.type === "zone" ? [node.data.name] : [])), [nodes]);

  const paneItems = (disabled: boolean): ReactNode => (
    <>
      <ContextMenuItem onSelect={() => menuPosition && actions.createTableAt(menuPosition)} disabled={disabled}>
        <Plus className="h-4 w-4 mr-2" /> {isCollection ? t("actions.addCollection") : t("actions.addTable")}
      </ContextMenuItem>
      {allowManualRelationships && (
        <ContextMenuItem onSelect={actions.openAddRelationship} disabled={disabled}>
          <GitCommitHorizontal className="h-4 w-4 mr-2" /> {t("actions.addRelationship")}
        </ContextMenuItem>
      )}
      <ContextMenuItem onSelect={() => menuPosition && actions.createNoteAt(menuPosition)} disabled={disabled}>
        <StickyNote className="h-4 w-4 mr-2" /> {t("actions.addNote")}
      </ContextMenuItem>
    </>
  );

  let menuItems: ReactNode;
  if (menuNode?.type === "table") {
    const table = menuNode as AppNode;
    const region = menuTarget?.region ?? "";
    const fieldId = region.startsWith("column:") ? region.slice(7) : region.startsWith("chevron:") ? region.slice(8) : "";
    const field = fieldId ? table.data.columns.find((c) => c.id === fieldId) : undefined;
    const tables = nodes.filter((n) => n.type === "table") as unknown as AppNode[];
    const fieldItems =
      fieldReferences && field ? (
        <>
          <ContextMenuLabel className="font-mono text-xs">{field.name}</ContextMenuLabel>
          {isContainerField(field) && (
            <>
              <ContextMenuItem onSelect={() => actions.toggleFieldCollapsed(table.id, field.id)}>
                {field.isCollapsed ? <ChevronRight className="h-4 w-4 mr-2" /> : <ChevronDown className="h-4 w-4 mr-2" />}
                {field.isCollapsed ? t("canvas.menu.expand") : t("canvas.menu.collapse")}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => actions.extractToCollection(table.id, field.id)} disabled={isLocked}>
                <Split className="h-4 w-4 mr-2" /> {t("canvas.menu.extractToCollection")}
              </ContextMenuItem>
            </>
          )}
          {canHoldReference(field) && (
            <ContextMenuSub>
              <ContextMenuSubTrigger disabled={isLocked}>
                <Link2 className="h-4 w-4 mr-2" /> {t("canvas.menu.referencesTo")}
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="max-h-80 overflow-y-auto">
                {referenceTargets(tables).map((target) => (
                  <ContextMenuItem
                    key={`${target.tableId}::${target.columnId}`}
                    className="font-mono text-xs"
                    onSelect={() => actions.setFieldReference(table.id, field.id, target)}
                  >
                    {field.ref?.tableId === target.tableId && field.ref.columnId === target.columnId ? (
                      <Check className="h-3.5 w-3.5 mr-2" />
                    ) : (
                      <span className="w-3.5 mr-2" />
                    )}
                    {target.tableLabel}.{target.columnPath}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
          {field.ref && (
            <>
              <ContextMenuItem
                onSelect={() => {
                  const targetId = field.ref?.tableId;
                  if (targetId && nodesById.has(targetId)) {
                    flowRef.current?.fitView({ nodes: [{ id: table.id }, { id: targetId }], duration: 300, maxZoom: 1.2 });
                  }
                }}
              >
                <Crosshair className="h-4 w-4 mr-2" /> {t("canvas.menu.goToTarget")}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => actions.embedReference(table.id, field.id)} disabled={isLocked}>
                <Layers className="h-4 w-4 mr-2" /> {t("canvas.menu.convertToEmbedded")}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => actions.setFieldReference(table.id, field.id, null)} disabled={isLocked}>
                <Unlink className="h-4 w-4 mr-2" /> {t("canvas.menu.removeReference")}
              </ContextMenuItem>
            </>
          )}
          <ContextMenuSeparator />
        </>
      ) : null;
    menuItems = (
      <>
        {fieldItems}
        {subcollections && (
          <ContextMenuItem onSelect={() => actions.addSubcollection(menuNode.id)} disabled={isLocked}>
            <FolderTree className="h-4 w-4 mr-2" /> {t("canvas.menu.addSubcollection")}
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={() => actions.copyTables([menuNode.id])}>
          <Copy className="h-4 w-4 mr-2" /> {isCollection ? t("canvas.menu.copyCollection") : t("canvas.menu.copyTable")}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => focusAiChatForTableNode(menuNode.id)}>
          <Sparkles className="h-4 w-4 mr-2" /> {t("canvas.menu.chatWithAi")}
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => actions.deleteNodes([menuNode.id])}
          className="text-destructive focus:text-destructive"
          disabled={isLocked}
        >
          <Trash2 className="h-4 w-4 mr-2" /> {isCollection ? t("canvas.menu.deleteCollection") : t("canvas.menu.deleteTable")}
        </ContextMenuItem>
      </>
    );
  } else if (menuNode?.type === "note") {
    menuItems = (
      <>
        <ContextMenuItem onSelect={() => setEditingNoteId(menuNode.id)} disabled={isLocked}>
          <Pencil className="h-4 w-4 mr-2" /> {t("canvas.menu.editNote")}
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => actions.deleteNodes([menuNode.id])}
          className="text-destructive focus:text-destructive"
          disabled={isLocked}
        >
          <Trash2 className="h-4 w-4 mr-2" /> {t("canvas.menu.deleteNote")}
        </ContextMenuItem>
      </>
    );
  } else if (menuNode?.type === "zone") {
    const zoneLocked = Boolean(menuNode.data.isLocked);
    menuItems = (
      <>
        <ContextMenuItem onSelect={() => actions.updateZone(menuNode.id, { isLocked: !zoneLocked })}>
          {zoneLocked ? <Unlock className="h-4 w-4 mr-2" /> : <Lock className="h-4 w-4 mr-2" />}
          {zoneLocked ? t("canvas.menu.unlockZone") : t("canvas.menu.lockZone")}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => setEditingZoneId(menuNode.id)} disabled={isLocked || zoneLocked}>
          <Pencil className="h-4 w-4 mr-2" /> {t("canvas.menu.editZone")}
        </ContextMenuItem>
        {paneItems(isLocked || zoneLocked)}
        <ContextMenuItem
          onSelect={() => actions.deleteNodes([menuNode.id])}
          className="text-destructive focus:text-destructive"
          disabled={isLocked || zoneLocked}
        >
          <Trash2 className="h-4 w-4 mr-2" /> {t("canvas.menu.deleteZone")}
        </ContextMenuItem>
      </>
    );
  } else if (menuNode?.type === "drawing") {
    menuItems = (
      <ContextMenuItem
        onSelect={() => actions.deleteNodes([menuNode.id])}
        className="text-destructive focus:text-destructive"
        disabled={!menuNode.draggable}
      >
        <Trash2 className="h-4 w-4 mr-2" /> {t("canvas.menu.deleteDrawing")}
      </ContextMenuItem>
    );
  } else {
    const menuEdge = menuTarget?.edge ? edges.find((edge) => edge.id === menuTarget.edge?.id) : undefined;
    const bends = usableBends(menuEdge?.data.bends);
    const reach = 12 / (flowRef.current?.getViewport().zoom ?? 1);
    const menuBend = menuPosition ? bends.findIndex((bend) => Math.hypot(bend.x - menuPosition.x, bend.y - menuPosition.y) <= Math.max(reach, 8)) : -1;
    menuItems = (
      <>
        {paneItems(isLocked)}
        <ContextMenuItem onSelect={() => menuPosition && actions.createZoneAt(menuPosition)} disabled={isLocked}>
          <SquareDashed className="h-4 w-4 mr-2" /> {t("actions.addZone")}
        </ContextMenuItem>
        {clipboardCount > 0 && (
          <ContextMenuItem onSelect={() => menuPosition && actions.paste(menuPosition)} disabled={isLocked}>
            <Clipboard className="h-4 w-4 mr-2" /> {t("canvas.menu.paste", { count: clipboardCount })}
          </ContextMenuItem>
        )}
        {menuEdge && menuBend >= 0 && (
          <ContextMenuItem
            onSelect={() => {
              const rest = bends.filter((_, i) => i !== menuBend);
              actions.setEdgeRoute(menuEdge.id, rest.length > 0 ? { bends: rest } : {});
            }}
            disabled={isLocked}
          >
            <Minus className="h-4 w-4 mr-2" /> {t("canvas.menu.removeBend")}
          </ContextMenuItem>
        )}
        {menuEdge && hasRoute(menuEdge.data) && (
          <ContextMenuItem onSelect={() => actions.setEdgeRoute(menuEdge.id, {})} disabled={isLocked}>
            <Spline className="h-4 w-4 mr-2" /> {t("canvas.menu.resetLine")}
          </ContextMenuItem>
        )}
        {menuEdge && (
          <ContextMenuItem
            onSelect={() => actions.deleteEdge(menuEdge.id)}
            className="text-destructive focus:text-destructive"
            disabled={isLocked}
          >
            <Trash2 className="h-4 w-4 mr-2" /> {t("canvas.menu.deleteRelationship")}
          </ContextMenuItem>
        )}
      </>
    );
  }

  // ---- Zones that fill the view. Zoomed in on a zone, there is no empty canvas left to pan from,
  // and dragging would move the zone instead. Such a zone is held still, and a drag inside it pans.
  // (Thoth Flow never pans from a press on a node, so the pan is done here.)
  const [coveringZones, setCoveringZones] = useState<ReadonlySet<string>>(NO_ZONES);
  const updateCoveringZones = useCallback(() => {
    const flow = flowRef.current;
    const box = containerRef.current;
    if (!flow || !box || box.clientWidth === 0 || box.clientHeight === 0) return;
    const { x, y, zoom } = flow.getViewport();
    const view = { x: -x / zoom, y: -y / zoom, width: box.clientWidth / zoom, height: box.clientHeight / zoom };
    const ids: string[] = [];
    for (const node of nodesRef.current) {
      if (node.type !== "zone") continue;
      const width = Math.min(view.x + view.width, node.position.x + (node.width ?? 300)) - Math.max(view.x, node.position.x);
      const height = Math.min(view.y + view.height, node.position.y + (node.height ?? 300)) - Math.max(view.y, node.position.y);
      if (width > 0 && height > 0 && (width * height) / (view.width * view.height) >= ZONE_COVERS_VIEW) ids.push(node.id);
    }
    setCoveringZones((previous) => (previous.size === ids.length && ids.every((id) => previous.has(id)) ? previous : new Set(ids)));
  }, []);
  useEffect(updateCoveringZones, [nodes, updateCoveringZones]);
  // Drawings get their place among the other nodes here (see `drawingLayers`).
  const laidDrawings = useRef<{ cards: readonly Rect[]; erasing: boolean; nodes: Map<ProcessedNode, FlowNode[]> }>({ cards: [], erasing: false, nodes: new Map() });
  const isErasing = drawingTool === "eraser";
  const exportInk = useUiStore((state) => state.exportInk);
  const flowNodes = useMemo((): FlowNode[] => {
    const held = coveringZones.size === 0 ? nodes : nodes.map((node) => (coveringZones.has(node.id) && node.draggable !== false ? { ...node, draggable: false } : node));
    if (!hasDrawings) return held;
    const cards = held.flatMap((node): Rect[] => {
      if (node.type === "table") return [{ ...node.position, width: TABLE_WIDTH, height: renderers.tableLayout(node as AppNode).height }];
      return node.type === "note" ? [{ ...node.position, width: node.width ?? 192, height: node.height ?? 192 }] : [];
    });
    // Nodes that stay the same object stay drawn, so keep them while neither the ink nor a card changed.
    const last = laidDrawings.current;
    const unchanged = last.erasing === isErasing && last.cards.length === cards.length && cards.every((card, i) => {
      const was = last.cards[i];
      return was?.x === card.x && was.y === card.y && was.width === card.width && was.height === card.height;
    });
    const laid = new Map<ProcessedNode, FlowNode[]>();
    const placed = held.flatMap((node): FlowNode[] => {
      if (node.type !== "drawing") return [node];
      const layers = (unchanged ? last.nodes.get(node) : undefined) ?? layDrawing(node, cards, isErasing);
      laid.set(node, layers);
      // While drawings move, only the drawing itself follows the pointer.
      return isMovingDrawings ? layers.slice(0, 1) : layers;
    });
    laidDrawings.current = { cards, erasing: isErasing, nodes: laid };
    if (!exportInk) return placed;
    // Ink on a card keeps the card's text colour: only the canvas behind it changes in an export.
    return placed.map((node) => (node.type === "drawing" && (node.zIndex ?? 0) < 0 && node.data?.["color"] === "ink" ? { ...node, data: { ...node.data, color: exportInk } } : node));
  }, [nodes, coveringZones, hasDrawings, isErasing, isMovingDrawings, exportInk, renderers]);
  const hoveredEdgeRef = useRef(false);
  const handleCoverPanStart = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const flow = flowRef.current;
      if (!flow || drawing || !panOnDrag || event.button !== 0 || coveringZones.size === 0 || hoveredEdgeRef.current) return;
      if (!(event.target instanceof HTMLCanvasElement)) return;
      const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const under = flow
        .getIntersectingNodes({ x: at.x, y: at.y, width: 1, height: 1 }, true)
        // A drawing is only where its line is, not in its whole box.
        .filter((node) => node.type !== "ink" && (node.type !== "drawing" || strokeRenderer.hitTest?.(node as StrokeNode, at.x - node.position.x, at.y - node.position.y, 4 / flow.getViewport().zoom)));
      // Only the zone itself: a table or note under the pointer keeps its own drag.
      if (under.length === 0 || under.some((node) => node.type !== "zone") || !under.some((node) => coveringZones.has(node.id))) return;
      const start = { x: event.clientX, y: event.clientY, viewport: flow.getViewport() };
      let panning = false;
      const move = (next: PointerEvent) => {
        const dx = next.clientX - start.x;
        const dy = next.clientY - start.y;
        if (!panning && Math.hypot(dx, dy) < 3) return;
        panning = true;
        if (containerRef.current) containerRef.current.style.cursor = "grabbing";
        flow.setViewport({ x: start.viewport.x + dx, y: start.viewport.y + dy, zoom: start.viewport.zoom });
      };
      const stop = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", stop);
        window.removeEventListener("pointercancel", stop);
        if (containerRef.current) containerRef.current.style.cursor = "";
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", stop);
      window.addEventListener("pointercancel", stop);
    },
    [panOnDrag, coveringZones, drawing],
  );

  const handleInit = useCallback(
    (instance: FlowInstance) => {
      flowRef.current = instance;
      // Apply a selection the store already holds (e.g. a table chosen before this canvas mounted).
      const { selectedNodeId: nodeId, selectedEdgeId: edgeId } = useStore.getState();
      if (nodeId) instance.setSelection({ nodes: [nodeId] });
      else if (edgeId) instance.setSelection({ edges: [edgeId] });
      onInit(instance);
      updateCoveringZones();
    },
    [onInit, updateCoveringZones],
  );

  const [zoomPercent, setZoomPercent] = useState(() => Math.round((defaultViewport?.zoom ?? 1) * 100));
  const handleViewportChange = useCallback(
    (viewport: Viewport) => {
      // The tooltip is positioned in screen space, so it goes stale as soon as the view moves.
      setTooltip((current) => (current ? null : current));
      setZoomPercent(Math.round(viewport.zoom * 100));
      updateCoveringZones();
      onViewportChange(viewport);
    },
    [onViewportChange, updateCoveringZones],
  );

  // ---- Editing text in place. The field is laid over the node in flow space, so it moves and zooms with it.
  const inlineNode = inlineEdit ? nodesById.get(inlineEdit.id) : undefined;
  let inlineEditor: ReactNode = null;
  if (inlineEdit && inlineNode && !isLocked) {
    const done = () => setInlineEdit(null);
    if (inlineEdit.kind === "note" && inlineNode.type === "note") {
      const note = inlineNode;
      inlineEditor = (
        <InlineTextEditor
          key={note.id}
          multiline
          label={t("schema:note.textLabel")}
          initial={note.data.text ?? ""}
          onCancel={done}
          onCommit={(text) => {
            if (text.trim() && text !== note.data.text) actions.updateNote(note.id, { text });
            done();
          }}
          className="resize-none rounded-md p-[14px] text-[14px] leading-[20px] outline outline-2 outline-blue-500"
          style={{
            left: note.position.x,
            top: note.position.y,
            width: note.width ?? 192,
            height: note.height ?? 192,
            // The note is drawn tilted; the field tilts with it.
            transform: "rotate(-2deg)",
            backgroundColor: "#fef08a",
            color: "#713f12",
            fontFamily: theme.sans,
          }}
        />
      );
    } else if (inlineEdit.kind === "zone" && inlineNode.type === "zone") {
      const zone = inlineNode;
      const zoneWidth = zone.width ?? 300;
      const zoneHeight = zone.height ?? 300;
      // The name sits at the top of the zone. Zoomed in, that can be off screen, so the field
      // is kept inside the part of the zone that is in view.
      let left = zone.position.x + 28;
      let width = Math.max(60, zoneWidth - 56);
      let top = zone.position.y + 4;
      const view = flowRef.current?.getViewport();
      const box = containerRef.current;
      if (view && box) {
        const pad = 16 / view.zoom;
        const viewLeft = -view.x / view.zoom;
        const viewTop = -view.y / view.zoom;
        const from = Math.max(left, viewLeft + pad);
        const to = Math.min(zone.position.x + zoneWidth - 28, viewLeft + box.clientWidth / view.zoom - pad);
        if (to - from >= 60) {
          left = from;
          width = to - from;
        }
        top = Math.min(Math.max(top, viewTop + pad), zone.position.y + zoneHeight - 32);
      }
      inlineEditor = (
        <InlineTextEditor
          key={zone.id}
          label={t("schema:zone.nameLabel")}
          initial={zone.data.name ?? ""}
          onCancel={done}
          onCommit={(text) => {
            const name = text.trim();
            if (name && name !== zone.data.name) {
              if (zoneNames.includes(name)) showError(t("schema:zone.nameTaken"));
              else actions.updateZone(zone.id, { name });
            }
            done();
          }}
          className="rounded text-center text-[16px] font-semibold leading-none outline outline-2 outline-blue-500"
          style={{
            left,
            top,
            width,
            height: 28,
            backgroundColor: cssColor(theme.card),
            color: cssColor(theme.text),
            fontFamily: theme.sans,
          }}
        />
      );
    } else if (inlineEdit.kind === "table" && inlineNode.type === "table") {
      const table = inlineNode as AppNode;
      const layout = renderers.tableLayout(table);
      inlineEditor = (
        <InlineTextEditor
          key={table.id}
          label={isCollection ? t("schema:addTable.nameLabel.collection") : t("schema:addTable.nameLabel.table")}
          initial={table.data.label ?? ""}
          onCancel={done}
          onCommit={(text) => {
            if (text.trim() !== table.data.label) actions.renameTable(table.id, text);
            done();
          }}
          className="rounded text-center text-[14px] font-semibold leading-none outline outline-2 outline-blue-500"
          style={{
            left: table.position.x + layout.inset + 4,
            top: table.position.y + layout.titleTop + 4,
            width: TABLE_WIDTH - (layout.inset + 4) * 2,
            height: (layout.badgeTop ?? layout.contentTop) - layout.titleTop - 8,
            backgroundColor: cssColor(theme.card),
            color: cssColor(theme.text),
            fontFamily: theme.sans,
          }}
        />
      );
    }
  }

  const buttonClass =
    "h-8 w-8 flex items-center justify-center border-b last:border-b-0 hover:bg-accent disabled:opacity-50 disabled:pointer-events-none";

  return (
    // The canvas stays left-to-right in every language: mirroring would swap where people placed
    // their tables, and the overlays are positioned in flow coordinates.
    <div ref={containerRef} dir="ltr" className="relative w-full h-full" style={{ backgroundColor: theme.canvas }}>
      {clipboardCount > 0 && (
        <div className="absolute top-4 z-[11] pointer-events-none" style={{ right: showMinimap ? 228 : 16 }}>
          <div className="flex items-center gap-2 rounded-md border bg-card px-3 py-1.5 text-xs shadow-md">
            <Clipboard className="h-3.5 w-3.5" />
            <span>{t("canvas.copiedCount", { count: clipboardCount })}</span>
          </div>
        </div>
      )}
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div className="w-full h-full" onPointerDown={handleCoverPanStart}>
            <ThothFlow
              key={diagramId ?? "none"}
              nodes={flowNodes}
              edges={edges}
              nodeTypes={renderers.nodeTypes}
              edgeTypes={renderers.edgeTypes}
              selectionMode="internal"
              // ThothBlueprint handles Delete itself (tables are soft-deleted so they can be restored)
              // and Space-to-pan itself (it also turns box selection off), so the canvas leaves both alone.
              deleteKeyCode={null}
              panActivationKeyCode={null}
              defaultViewport={defaultViewport}
              panOnDrag={panOnDrag}
              selectionOnDrag={selectionOnDrag}
              nodesDraggable={!isLocked}
              nodesConnectable={!isLocked && allowManualRelationships}
              elementsSelectable={!isLocked}
              snapToGrid={snapToGrid}
              snapGrid={SNAP_GRID}
              background={background}
              minimap={minimap}
              edgeSpacing={edgeSpacing}
              drawing={drawing}
              onDraw={handleDraw}
              onInit={handleInit}
              onError={onRendererError}
              onFallback={onRendererFallback}
              onNodesChange={onNodesChange}
              onSelectionChange={handleSelectionChange}
              onConnect={actions.connect}
              isValidConnection={isValidConnection}
              onConnectEnd={handleConnectEnd}
              connectionLineStyle={CONNECTION_LINE}
              edgesReconnectable={!isLocked && allowManualRelationships}
              onReconnectStart={handleReconnectStart}
              onReconnect={handleReconnect}
              onReconnectEnd={handleReconnectEnd}
              elevateEdgesOnSelect
              onNodeDragStart={handleNodeDragStart}
              onNodeDrag={handleNodeDrag}
              onNodeDragStop={handleNodeDragStop}
              onNodeClick={handleNodeClick}
              onNodeDoubleClick={handleNodeDoubleClick}
              onNodeMouseEnter={handleNodeHover}
              onNodeMouseMove={handleNodeHover}
              onNodeMouseLeave={handleNodeLeave}
              onNodeContextMenu={handleNodeContextMenu}
              onEdgeMouseEnter={(_, edge) => {
                hoveredEdgeRef.current = true;
                actions.setHoveredEdge(edge.id);
              }}
              onEdgeMouseLeave={() => {
                hoveredEdgeRef.current = false;
                actions.setHoveredEdge(null);
              }}
              onEdgeContextMenu={handleEdgeContextMenu}
              onEdgeControlDrag={handleEdgeControlDrag}
              onPaneContextMenu={handlePaneContextMenu}
              onPaneMouseMove={(event) => onPointerMove({ x: event.clientX, y: event.clientY })}
              onViewportChange={handleViewportChange}
              onFrame={handleFrame}
            >
              {menuButton}
              {inlineEditor && <ViewportPortal>{inlineEditor}</ViewportPortal>}
              {tooltip && !isDragging && (
                <div
                  className="absolute z-50 w-48 overflow-hidden rounded-md border bg-popover p-1.5 text-xs text-popover-foreground shadow-md"
                  style={{ left: tooltip.left, top: tooltip.top }}
                >
                  <ColumnTooltipBody column={tooltip.column} />
                </div>
              )}
            </ThothFlow>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent>{menuItems}</ContextMenuContent>
      </ContextMenu>

      {drawingTool && (
        <DrawingBar
          tool={drawingTool}
          color={penColor}
          width={penWidth}
          onToolChange={chooseTool}
          onColorChange={(color) => onPenChange({ penColor: color })}
          onWidthChange={(width) => onPenChange({ penWidth: width })}
          onClose={() => chooseTool(null)}
        />
      )}

      <div
        role="toolbar"
        aria-label={t("canvas.controls.label")}
        aria-orientation="vertical"
        className="absolute left-3 bottom-3 rtl:bottom-24 z-[5] flex flex-col overflow-hidden rounded-md border bg-background shadow-sm"
      >
        <ToolbarButton className={buttonClass} label={t("canvas.controls.zoomIn")} onClick={() => flowRef.current?.zoomIn()}>
          <Plus className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          className={`${buttonClass} text-[11px] font-medium tabular-nums`}
          label={t("canvas.controls.resetZoom")}
          onClick={(event) => {
            const flow = flowRef.current;
            const area = (event.currentTarget.closest("[role=toolbar]") as HTMLElement | null)?.offsetParent as HTMLElement | null;
            if (!flow || !area) return;
            // Zoom to 100% around the middle of the canvas, not its corner.
            const { x, y, zoom } = flow.getViewport();
            flow.setCenter((area.clientWidth / 2 - x) / zoom, (area.clientHeight / 2 - y) / zoom, { zoom: 1, duration: 200 });
          }}
        >
          {zoomPercent}%
        </ToolbarButton>
        <ToolbarButton className={buttonClass} label={t("canvas.controls.zoomOut")} onClick={() => flowRef.current?.zoomOut()}>
          <Minus className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton className={buttonClass} label={t("canvas.controls.fitView")} onClick={() => flowRef.current?.fitView({ duration: 200 })}>
          <Maximize className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          className={buttonClass}
          label={isLocked ? t("canvas.controls.unlockDiagram") : t("canvas.controls.lockDiagram")}
          pressed={isLocked}
          warn
          onClick={actions.toggleLock}
          data-tour="editor-control-lock"
        >
          {isLocked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
        </ToolbarButton>
        <ToolbarButton
          className={buttonClass}
          label={t("canvas.controls.snapToGrid")}
          pressed={snapToGrid}
          onClick={actions.toggleSnapToGrid}
          data-tour="editor-control-snap"
        >
          <Magnet className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          className={buttonClass}
          label={t("canvas.controls.freePanning")}
          pressed={freePanning}
          onClick={actions.toggleFreePanning}
        >
          <Move className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          className={buttonClass}
          label={t("canvas.controls.minimap")}
          pressed={showMinimap}
          onClick={actions.toggleMinimap}
          data-tour="editor-control-minimap"
        >
          <MapIcon className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          className={buttonClass}
          label={t("canvas.controls.draw")}
          pressed={drawingTool !== null}
          onClick={() => chooseTool(drawingTool ? null : "pen")}
          disabled={isLocked}
        >
          <Pen className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          className={buttonClass}
          label={isCollection ? t("canvas.controls.reorganizeCollections") : t("canvas.controls.reorganizeTables")}
          onClick={actions.reorganize}
          disabled={isLocked}
          data-tour="editor-control-reorganize"
        >
          <LayoutGrid className="h-4 w-4" />
        </ToolbarButton>
      </div>
      {showStats && (
        <div className="absolute left-14 bottom-3 z-[5] pointer-events-none rounded-md border bg-background/90 px-2 py-1 text-[11px] text-muted-foreground shadow-sm">
          <span ref={statsRef} />
        </div>
      )}

      {editingNote?.type === "note" && (
        <EditNoteDialog
          isOpen
          onOpenChange={(open) => !open && setEditingNoteId(null)}
          initialText={editingNote.data.text || ""}
          onUpdateNote={(text) => actions.updateNote(editingNote.id, { text })}
        />
      )}
      {editingZone?.type === "zone" && (
        <EditZoneDialog
          isOpen
          onOpenChange={(open) => !open && setEditingZoneId(null)}
          initialName={editingZone.data.name || ""}
          initialColor={editingZone.data.color || ""}
          onUpdateZone={(name, color) => actions.updateZone(editingZone.id, { name, ...(color ? { color } : {}) })}
          existingZoneNames={zoneNames}
          excludeName={editingZone.data.name || ""}
        />
      )}
    </div>
  );
}

/** How a toggle looks while it is on: a tinted button with a bar on its edge, so the state reads without hovering. */
const TOGGLE_ON = {
  primary: "bg-primary/15 text-primary shadow-[inset_2px_0_0_hsl(var(--primary))] hover:bg-primary/20",
  warning: "bg-warning/15 text-warning shadow-[inset_2px_0_0_hsl(var(--warning))] hover:bg-warning/20",
} as const;

/** A canvas control: tooltip on the right, accessible name, and pressed state for toggles. */
function ToolbarButton({
  label,
  pressed,
  warn = false,
  className,
  children,
  ...props
}: { label: string; pressed?: boolean | undefined; warn?: boolean; children: ReactNode } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">) {
  const { t } = useTranslation("editor");
  // A toggle that is off is dimmed, so on and off differ at a glance.
  const state = pressed === undefined ? "" : pressed ? (warn ? TOGGLE_ON.warning : TOGGLE_ON.primary) : "text-muted-foreground";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} aria-pressed={pressed} className={`${className ?? ""} ${state}`} {...props}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">
        {label}
        {pressed !== undefined ? <span className="ml-1.5 text-muted-foreground">{pressed ? t("canvas.controls.on") : t("canvas.controls.off")}</span> : null}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * A text field laid over a node, for editing its text in place. Enter saves (Ctrl or Cmd + Enter in
 * a note, where Enter starts a new line), Escape cancels, and clicking away saves.
 */
function InlineTextEditor({
  initial,
  label,
  multiline = false,
  className,
  style,
  onCommit,
  onCancel,
}: {
  initial: string;
  label: string;
  multiline?: boolean;
  className: string;
  style: CSSProperties;
  onCommit: (text: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  // Escape and Enter both blur the field; this says which one it was.
  const settled = useRef(false);
  const focus = useCallback((element: HTMLInputElement | HTMLTextAreaElement | null) => {
    if (!element || document.activeElement === element) return;
    element.focus();
    element.select();
  }, []);
  const finish = (save: boolean) => {
    if (settled.current) return;
    settled.current = true;
    if (save) onCommit(value);
    else onCancel();
  };
  const shared = {
    ref: focus,
    value,
    "aria-label": label,
    dir: "auto" as const,
    spellCheck: false,
    className: `absolute pointer-events-auto border-0 px-1.5 ${className}`,
    style,
    onBlur: () => finish(true),
    // The canvas must not see these: a drag would move the node, a key would run a shortcut.
    onPointerDown: (event: ReactPointerEvent) => event.stopPropagation(),
    onDoubleClick: (event: ReactMouseEvent) => event.stopPropagation(),
    onKeyDown: (event: ReactKeyboardEvent) => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      } else if (event.key === "Enter" && (!multiline || event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        finish(true);
      }
    },
  };
  return multiline ? (
    <textarea {...shared} onChange={(event) => setValue(event.target.value)} />
  ) : (
    <input type="text" {...shared} onChange={(event) => setValue(event.target.value)} />
  );
}
