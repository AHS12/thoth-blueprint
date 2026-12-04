import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Engine, type EngineCallbacks } from "./engine";
import {
  type Connection,
  type EdgeChange,
  type EdgeControlDrag,
  type EdgeRenderers,
  type FlowEdge,
  type FlowInstance,
  type FlowNode,
  type FrameStats,
  type NodeChange,
  type NodeHoverInfo,
  type NodeRenderers,
  type SelectionParams,
  type Viewport,
} from "./types";

/**
 * Props follow `<ReactFlow>` wherever the concept exists there. The main
 * difference is `nodeTypes` / `edgeTypes`: they map to draw routines
 * (see `NodeRenderer`) instead of React components.
 */
export interface ThothFlowProps {
  nodes: readonly FlowNode[];
  edges: readonly FlowEdge[];
  nodeTypes: NodeRenderers;
  /** `default` is used for edges without a matching type. */
  edgeTypes: EdgeRenderers;
  defaultViewport?: Viewport | undefined;
  /** Fit all nodes on mount when no `defaultViewport` is given. */
  fitView?: boolean;
  minZoom?: number;
  maxZoom?: number;
  panOnDrag?: boolean;
  selectionOnDrag?: boolean;
  nodesDraggable?: boolean;
  nodesConnectable?: boolean;
  elementsSelectable?: boolean;
  zoomOnDoubleClick?: boolean;
  snapToGrid?: boolean;
  snapGrid?: readonly [number, number];
  connectionRadius?: number;
  /**
   * "props" (default) mirrors XY Flow: `node.selected` is the source of truth
   * and `select` changes are emitted. "internal" keeps the selection inside
   * the canvas and reports it only via `onSelectionChange`, so selecting
   * never touches your node array.
   */
  selectionMode?: "props" | "internal";
  /** Dot grid drawn behind the canvas; pass `null` to disable. */
  background?: { gap?: number; size?: number; color: string } | null;
  className?: string;
  style?: CSSProperties;
  /** Rendered above the canvas in screen space. Use `<ViewportPortal>` for flow-space content. */
  children?: ReactNode;

  onNodesChange?: (changes: NodeChange[]) => void;
  onEdgesChange?: (changes: EdgeChange[]) => void;
  onSelectionChange?: (selection: SelectionParams) => void;
  onConnect?: (connection: Connection) => void;
  onNodeClick?: (event: MouseEvent, node: FlowNode) => void;
  onNodeDoubleClick?: (event: MouseEvent, node: FlowNode) => void;
  onNodeDragStart?: (event: MouseEvent, node: FlowNode, nodes: FlowNode[]) => void;
  onNodeDrag?: (event: MouseEvent, node: FlowNode, nodes: FlowNode[]) => void;
  onNodeDragStop?: (event: MouseEvent, node: FlowNode, nodes: FlowNode[]) => void;
  onNodeMouseEnter?: (event: MouseEvent, node: FlowNode, info: NodeHoverInfo) => void;
  onNodeMouseMove?: (event: MouseEvent, node: FlowNode, info: NodeHoverInfo) => void;
  onNodeMouseLeave?: (event: MouseEvent, node: FlowNode) => void;
  onNodeContextMenu?: (event: MouseEvent, node: FlowNode) => void;
  onEdgeClick?: (event: MouseEvent, edge: FlowEdge) => void;
  onEdgeMouseEnter?: (event: MouseEvent, edge: FlowEdge) => void;
  onEdgeMouseLeave?: (event: MouseEvent, edge: FlowEdge) => void;
  onEdgeContextMenu?: (event: MouseEvent, edge: FlowEdge) => void;
  /** Drag of a control point declared by an edge renderer's `controls`. */
  onEdgeControlDrag?: (drag: EdgeControlDrag) => void;
  onPaneClick?: (event: MouseEvent) => void;
  onPaneContextMenu?: (event: MouseEvent) => void;
  onPaneMouseMove?: (event: MouseEvent) => void;
  onViewportChange?: (viewport: Viewport) => void;
  onFrame?: (stats: FrameStats) => void;
  onInit?: (instance: FlowInstance) => void;
  /**
   * The canvas cannot draw: WebGL2 could not start, or its context was lost
   * and did not come back. Use it to fall back to another renderer.
   */
  onError?: (error: Error) => void;
}

const ViewportLayerContext = createContext<HTMLElement | null>(null);

/**
 * Renders children in flow coordinates: they pan and zoom with the diagram,
 * like XY Flow's `<ViewportPortal>`. Must be a descendant of `<ThothFlow>`.
 */
export function ViewportPortal({ children }: { children: ReactNode }) {
  const layer = useContext(ViewportLayerContext);
  return layer ? createPortal(children, layer) : null;
}

const CONTEXT_RESTORE_GRACE_MS = 4000;
const NO_STATS: FrameStats = { frameMs: 0, instances: 0, visibleNodes: 0, visibleEdges: 0, totalNodes: 0, totalEdges: 0 };

export const ThothFlow = forwardRef<FlowInstance, ThothFlowProps>(function ThothFlow(props, ref) {
  const {
    nodes,
    edges,
    nodeTypes,
    edgeTypes,
    minZoom = 0.01,
    maxZoom = 2,
    panOnDrag = true,
    selectionOnDrag = false,
    nodesDraggable = true,
    nodesConnectable = true,
    elementsSelectable = true,
    zoomOnDoubleClick = true,
    snapToGrid = false,
    snapGrid,
    connectionRadius = 20,
    selectionMode = "props",
    background,
    className,
    style,
    children,
  } = props;

  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const [viewportLayer, setViewportLayer] = useState<HTMLDivElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  layerRef.current = viewportLayer;
  const propsRef = useRef(props);
  propsRef.current = props;

  const instance = useMemo<FlowInstance>(
    () => ({
      getNodes: () => engineRef.current?.getNodes() ?? [],
      getNode: (id) => engineRef.current?.getNode(id),
      getEdges: () => engineRef.current?.getEdges() ?? [],
      getEdge: (id) => engineRef.current?.getEdge(id),
      getViewport: () => engineRef.current?.getViewport() ?? { x: 0, y: 0, zoom: 1 },
      getZoom: () => engineRef.current?.getViewport().zoom ?? 1,
      setViewport: (viewport, options) => engineRef.current?.setViewport(viewport, options),
      fitView: (options) => engineRef.current?.fitView(options),
      zoomIn: (options) => engineRef.current?.zoomIn(options),
      zoomOut: (options) => engineRef.current?.zoomOut(options),
      zoomTo: (zoom, options) => engineRef.current?.zoomTo(zoom, options),
      screenToFlowPosition: (point) => engineRef.current?.screenToFlowPosition(point) ?? point,
      flowToScreenPosition: (point) => engineRef.current?.flowToScreenPosition(point) ?? point,
      setSelection: (selection) => engineRef.current?.setSelection(selection),
      getSelection: () => engineRef.current?.getSelection() ?? { nodes: [], edges: [] },
      setNodePositionOverrides: (positions) => engineRef.current?.setNodePositionOverrides(positions),
      toPng: (options) => {
        if (!engineRef.current) throw new Error("thoth-flow: canvas is not mounted");
        return engineRef.current.toPng(options);
      },
      toSvg: (options) => {
        if (!engineRef.current) throw new Error("thoth-flow: canvas is not mounted");
        return engineRef.current.toSvg(options);
      },
      redraw: () => engineRef.current?.requestRender(),
      getStats: () => engineRef.current?.getStats() ?? NO_STATS,
    }),
    [],
  );
  useImperativeHandle(ref, () => instance, [instance]);

  // Engine lifetime. Data is pushed in the effects below; callbacks read the
  // latest props through a ref so they never force the engine to be rebuilt.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let engine: Engine;
    try {
      engine = new Engine(canvas);
    } catch (error) {
      propsRef.current.onError?.(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    engineRef.current = engine;
    const p = () => propsRef.current;
    // A lost context normally returns within moments; if it does not, report it.
    let lostTimer: ReturnType<typeof setTimeout> | null = null;

    const callbacks: EngineCallbacks = {
      onNodesChange: (changes) => p().onNodesChange?.(changes),
      onEdgesChange: (changes) => p().onEdgesChange?.(changes),
      onSelectionChange: (selection) => p().onSelectionChange?.(selection),
      onConnect: (connection) => p().onConnect?.(connection),
      onNodeClick: (event, node) => p().onNodeClick?.(event, node),
      onNodeDoubleClick: (event, node) => p().onNodeDoubleClick?.(event, node),
      onNodeDragStart: (event, node, all) => p().onNodeDragStart?.(event, node, all),
      onNodeDrag: (event, node, all) => p().onNodeDrag?.(event, node, all),
      onNodeDragStop: (event, node, all) => p().onNodeDragStop?.(event, node, all),
      onNodeMouseEnter: (event, node, info) => p().onNodeMouseEnter?.(event, node, info),
      onNodeMouseMove: (event, node, info) => p().onNodeMouseMove?.(event, node, info),
      onNodeMouseLeave: (event, node) => p().onNodeMouseLeave?.(event, node),
      onNodeContextMenu: (event, node) => p().onNodeContextMenu?.(event, node),
      onEdgeClick: (event, edge) => p().onEdgeClick?.(event, edge),
      onEdgeMouseEnter: (event, edge) => p().onEdgeMouseEnter?.(event, edge),
      onEdgeMouseLeave: (event, edge) => p().onEdgeMouseLeave?.(event, edge),
      onEdgeContextMenu: (event, edge) => p().onEdgeContextMenu?.(event, edge),
      onEdgeControlDrag: (drag) => p().onEdgeControlDrag?.(drag),
      onPaneClick: (event) => p().onPaneClick?.(event),
      onPaneContextMenu: (event) => p().onPaneContextMenu?.(event),
      onPaneMouseMove: (event) => p().onPaneMouseMove?.(event),
      onViewportChange: (viewport) => p().onViewportChange?.(viewport),
      onContextLost: () => {
        if (lostTimer) clearTimeout(lostTimer);
        lostTimer = setTimeout(() => p().onError?.(new Error("thoth-flow: the WebGL context was lost and not restored")), CONTEXT_RESTORE_GRACE_MS);
      },
      onContextRestored: () => {
        if (lostTimer) clearTimeout(lostTimer);
        lostTimer = null;
      },
      onFrame: (viewport, stats) => {
        const host = hostRef.current;
        const bg = p().background;
        if (host && bg) {
          // XY Flow's dot background, done with one CSS gradient instead of DOM or GPU work.
          const gap = (bg.gap ?? 20) * viewport.zoom;
          if (gap < 6) {
            host.style.backgroundImage = "none";
          } else {
            const radius = Math.max(0.4, ((bg.size ?? 1) * viewport.zoom) / 2);
            host.style.backgroundImage = `radial-gradient(circle, ${bg.color} ${radius - 0.25}px, transparent ${radius + 0.25}px)`;
            host.style.backgroundSize = `${gap}px ${gap}px`;
            host.style.backgroundPosition = `${viewport.x - gap / 2}px ${viewport.y - gap / 2}px`;
          }
        } else if (host) {
          host.style.backgroundImage = "none";
        }
        // Keep flow-space DOM (ViewportPortal) locked to the canvas, on the same pixel grid.
        const layer = layerRef.current;
        if (layer) {
          const dpr = window.devicePixelRatio || 1;
          layer.style.transform = `translate(${Math.round(viewport.x * dpr) / dpr}px, ${Math.round(viewport.y * dpr) / dpr}px) scale(${viewport.zoom})`;
        }
        p().onFrame?.(stats);
      },
    };
    engine.setCallbacks(callbacks);

    const initial = propsRef.current;
    engine.setOptions({ selectionMode: initial.selectionMode ?? "props" });
    engine.setRenderers(initial.nodeTypes as never, initial.edgeTypes as never);
    engine.setNodes(initial.nodes);
    engine.setEdges(initial.edges);
    if (initial.defaultViewport) {
      engine.setViewport(initial.defaultViewport);
    } else if (initial.fitView !== false) {
      // Wait a frame so the canvas has been measured.
      requestAnimationFrame(() => requestAnimationFrame(() => engineRef.current === engine && engine.fitView()));
    }
    initial.onInit?.(instance);

    return () => {
      if (lostTimer) clearTimeout(lostTimer);
      engine.destroy();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [instance]);

  useEffect(() => {
    engineRef.current?.setRenderers(nodeTypes as never, edgeTypes as never);
  }, [nodeTypes, edgeTypes]);

  useEffect(() => {
    engineRef.current?.setNodes(nodes);
  }, [nodes]);

  useEffect(() => {
    engineRef.current?.setEdges(edges);
  }, [edges]);

  useEffect(() => {
    engineRef.current?.setOptions({
      minZoom,
      maxZoom,
      panOnDrag,
      selectionOnDrag,
      nodesDraggable,
      nodesConnectable,
      elementsSelectable,
      zoomOnDoubleClick,
      connectionRadius,
      selectionMode,
      snapGrid: snapToGrid ? snapGrid ?? [15, 15] : null,
    });
  }, [minZoom, maxZoom, panOnDrag, selectionOnDrag, nodesDraggable, nodesConnectable, elementsSelectable, zoomOnDoubleClick, connectionRadius, selectionMode, snapToGrid, snapGrid]);

  useEffect(() => {
    engineRef.current?.requestRender();
  }, [background, viewportLayer]);

  return (
    <div
      ref={hostRef}
      className={className}
      style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", ...style }}
    >
      <canvas
        ref={canvasRef}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", touchAction: "none" }}
      />
      {/* Flow-space layer for ViewportPortal: its transform follows the viewport every frame. */}
      <div
        ref={setViewportLayer}
        style={{ position: "absolute", top: 0, left: 0, width: 0, height: 0, transformOrigin: "0 0", pointerEvents: "none" }}
      />
      <ViewportLayerContext.Provider value={viewportLayer}>
        <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>{children}</div>
      </ViewportLayerContext.Provider>
    </div>
  );
});
