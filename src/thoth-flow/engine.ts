/**
 * Framework-agnostic core: owns the canvas, viewport, culling, display-list
 * caching, hit testing and pointer interaction. React (or anything else)
 * only feeds it data and listens to callbacks.
 */
import { Atlas, clearTextCaches, fontMetrics } from "./atlas";
import { Batch, MODE_DASH, MODE_LINE, MODE_RECT, MODE_SHADOW, MODE_TEXT } from "./batch";
import { Recorder, type Cmd } from "./display-list";
import { distanceToPolylineSq, smoothStepGeometry } from "./path";
import { commandsToSvg, polylineToSvg } from "./svg";
import {
  type Connection,
  type EdgeChange,
  type EdgeControl,
  type EdgeControlDrag,
  type EdgeGeometry,
  type EdgeRenderer,
  type EdgeStyle,
  type FitViewOptions,
  type FlowEdge,
  type FlowNode,
  type FrameStats,
  type HandleDef,
  type HandlePosition,
  type ImageExportOptions,
  type NodeChange,
  type NodeHoverInfo,
  type NodeRenderer,
  type ResizeSpec,
  type RGBA,
  type SelectionParams,
  type Side,
  type Viewport,
  type XY,
} from "./types";

interface NodeCache {
  version: number;
  nodeWidth: number | undefined;
  nodeHeight: number | undefined;
  width: number;
  height: number;
  list: Cmd[] | null;
  selected: boolean;
  dragging: boolean;
  revision: string | number | undefined;
  handles: readonly HandleDef[] | null;
}

interface EdgeCache {
  source: FlowNode;
  target: FlowNode;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  edge: FlowEdge;
  version: number;
  geometry: EdgeGeometry;
  decoration: Cmd[] | null;
  controls: readonly EdgeControl[] | null;
  decorationSelected: boolean;
}

interface Override {
  x: number;
  y: number;
  w?: number;
  h?: number;
}

export interface EngineCallbacks {
  onNodesChange?: ((changes: NodeChange[]) => void) | undefined;
  onEdgesChange?: ((changes: EdgeChange[]) => void) | undefined;
  onSelectionChange?: ((selection: SelectionParams) => void) | undefined;
  onConnect?: ((connection: Connection) => void) | undefined;
  onNodeClick?: ((event: MouseEvent, node: FlowNode) => void) | undefined;
  onNodeDoubleClick?: ((event: MouseEvent, node: FlowNode) => void) | undefined;
  onNodeDragStart?: ((event: MouseEvent, node: FlowNode, nodes: FlowNode[]) => void) | undefined;
  onNodeDrag?: ((event: MouseEvent, node: FlowNode, nodes: FlowNode[]) => void) | undefined;
  onNodeDragStop?: ((event: MouseEvent, node: FlowNode, nodes: FlowNode[]) => void) | undefined;
  onNodeMouseEnter?: ((event: MouseEvent, node: FlowNode, info: NodeHoverInfo) => void) | undefined;
  onNodeMouseMove?: ((event: MouseEvent, node: FlowNode, info: NodeHoverInfo) => void) | undefined;
  onNodeMouseLeave?: ((event: MouseEvent, node: FlowNode) => void) | undefined;
  onNodeContextMenu?: ((event: MouseEvent, node: FlowNode) => void) | undefined;
  onEdgeClick?: ((event: MouseEvent, edge: FlowEdge) => void) | undefined;
  onEdgeMouseEnter?: ((event: MouseEvent, edge: FlowEdge) => void) | undefined;
  onEdgeMouseLeave?: ((event: MouseEvent, edge: FlowEdge) => void) | undefined;
  onEdgeContextMenu?: ((event: MouseEvent, edge: FlowEdge) => void) | undefined;
  onEdgeControlDrag?: ((drag: EdgeControlDrag) => void) | undefined;
  onPaneClick?: ((event: MouseEvent) => void) | undefined;
  onPaneContextMenu?: ((event: MouseEvent) => void) | undefined;
  onPaneMouseMove?: ((event: MouseEvent) => void) | undefined;
  onViewportChange?: ((viewport: Viewport) => void) | undefined;
  /** The GPU dropped the WebGL context (driver reset, GPU process crash). Drawing stops until it is restored. */
  onContextLost?: (() => void) | undefined;
  onContextRestored?: (() => void) | undefined;
  /** Called after every rendered frame. */
  onFrame?: ((viewport: Viewport, stats: FrameStats) => void) | undefined;
}

export interface EngineOptions {
  minZoom: number;
  maxZoom: number;
  panOnDrag: boolean;
  /** Drag on the pane draws a selection box when panning is off (Shift always does). */
  selectionOnDrag: boolean;
  nodesDraggable: boolean;
  nodesConnectable: boolean;
  elementsSelectable: boolean;
  zoomOnDoubleClick: boolean;
  snapGrid: readonly [number, number] | null;
  /** How close (flow units) a dragged connection must come to a target handle. */
  connectionRadius: number;
  /** Edge decorations (badges) are skipped below this zoom. */
  edgeLabelMinZoom: number;
  /**
   * "props": `node.selected` / `edge.selected` are the source of truth and
   * `select` changes are emitted, exactly like XY Flow.
   * "internal": the engine keeps the selection itself and only reports it
   * through `onSelectionChange`, which avoids touching node data at all.
   */
  selectionMode: "props" | "internal";
}

const DEFAULT_OPTIONS: EngineOptions = {
  minZoom: 0.01,
  maxZoom: 2,
  panOnDrag: true,
  selectionOnDrag: false,
  nodesDraggable: true,
  nodesConnectable: true,
  elementsSelectable: true,
  zoomOnDoubleClick: true,
  snapGrid: null,
  connectionRadius: 20,
  edgeLabelMinZoom: 0.3,
  selectionMode: "props",
};

const CELL = 1000;
const MAX_CELLS_PER_NODE = 64;
/** Below this on-screen size text is drawn as a faint bar; below GONE it is skipped. */
const GREEK_PX = 4.5;
const GONE_PX = 1.5;
const TEXT_SETTLE_MS = 120;
const RASTER_BUDGET = 600;
/** Nodes whose shorter side is below this many device pixels are drawn as a single chip. */
const LOD_CHIP_PX = 14;
const DRAG_THRESHOLD = 3;
const EDGE_HIT_PX = 6;
const DOUBLE_CLICK_MS = 300;
/** Radius of a connection handle's hit area, in flow units (XY Flow handles are 10px wide). */
const HANDLE_HIT = 6;
const RESIZE_HANDLE_PX = 12;
const MAX_EXPORT_PX = 8192;

const CONNECTION_LINE: RGBA = [0.694, 0.694, 0.718, 1];
const SELECTION_FILL: RGBA = [0, 0.349, 0.863, 0.08];
const SELECTION_STROKE: RGBA = [0, 0.349, 0.863, 0.8];
const NO_RADIUS = [0, 0, 0, 0] as const;
const OPPOSITE: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };

const cellKey = (cx: number, cy: number) => (cx + 0x8000) * 0x10000 + (cy + 0x8000);

type Mode = "pending" | "drag" | "pan" | "box" | "resize" | "control" | "connect" | "none";

interface Press {
  pointerId: number;
  button: number;
  startX: number;
  startY: number;
  startFlow: XY;
  viewport: Viewport;
  mode: Mode;
  shift: boolean;
  nodeIndex: number;
  edge: FlowEdge | null;
  drag?: { primary: string; starts: Map<string, XY> };
  resize?: { id: string; dirX: number; dirY: number; x: number; y: number; w: number; h: number; spec: ResizeSpec; sin: number; cos: number };
  control?: { edge: FlowEdge; controlId: string; labelX: number; labelY: number };
  connect?: { nodeId: string; handle: HandleDef; to: XY; target: { nodeId: string; handle: HandleDef } | null };
  box?: { x: number; y: number };
}

export class Engine {
  private gl: WebGL2RenderingContext;
  private batch: Batch;
  private atlas: Atlas;
  private options: EngineOptions = { ...DEFAULT_OPTIONS };
  private callbacks: EngineCallbacks = {};

  private nodes: readonly FlowNode[] = [];
  private nodeIndex = new Map<string, number>();
  private bx = new Float64Array(0);
  private by = new Float64Array(0);
  private bw = new Float64Array(0);
  private bh = new Float64Array(0);
  private stamp = new Uint32Array(0);
  private stampValue = 0;
  private grid = new Map<number, number[]>();
  private large: number[] = [];

  private edges: readonly FlowEdge[] = [];
  private edgeById = new Map<string, FlowEdge>();
  private edgeCache = new Map<string, EdgeCache>();
  private visibleEdges: EdgeCache[] = [];

  private nodeRenderers: Record<string, NodeRenderer> = {};
  private edgeRenderers: Record<string, EdgeRenderer> = {};
  private nodeCache = new WeakMap<object, NodeCache>();
  private version = 1;

  private selNodes = new Set<string>();
  private selEdges = new Set<string>();
  /** Temporary positions / sizes shown instead of the node data (drag, resize, host overrides). */
  private overrides = new Map<string, Override>();

  private viewport: Viewport = { x: 0, y: 0, zoom: 1 };
  private cssWidth = 1;
  private cssHeight = 1;
  private deviceWidth = 1;
  private deviceHeight = 1;
  private dpr = 1;
  private textScale = 0;
  private lastZoomChange = 0;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;

  private raf = 0;
  private animation = 0;
  private destroyed = false;
  private contextLost = false;
  private exporting = false;
  private resizeObserver: ResizeObserver;
  private stats: FrameStats = { frameMs: 0, instances: 0, visibleNodes: 0, visibleEdges: 0, totalNodes: 0, totalEdges: 0 };

  private press: Press | null = null;
  private touches = new Map<number, XY>();
  private pinch: { distance: number; midX: number; midY: number; viewport: Viewport } | null = null;
  private hoverNodeId: string | null = null;
  private hoverEdgeId: string | null = null;
  private lastClick = { time: 0, key: "" };

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: true, premultipliedAlpha: true, depth: false, stencil: false });
    if (!gl) throw new Error("thoth-flow: WebGL2 is not available");
    this.gl = gl;
    const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.atlas = new Atlas(Math.min(maxTexture, (window.devicePixelRatio || 1) > 1 ? 4096 : 2048));
    this.batch = new Batch(gl, this.atlas.size);

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("contextmenu", this.onContextMenu);
    canvas.addEventListener("webglcontextlost", this.onContextLost);
    canvas.addEventListener("webglcontextrestored", this.onContextRestored);
    document.fonts?.addEventListener?.("loadingdone", this.onFontsLoaded);

    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || this.exporting) return;
      const device = entry.devicePixelContentBoxSize?.[0];
      this.dpr = window.devicePixelRatio || 1;
      this.cssWidth = Math.max(1, entry.contentRect.width);
      this.cssHeight = Math.max(1, entry.contentRect.height);
      this.deviceWidth = Math.max(1, device ? device.inlineSize : Math.round(this.cssWidth * this.dpr));
      this.deviceHeight = Math.max(1, device ? device.blockSize : Math.round(this.cssHeight * this.dpr));
      this.requestRender();
    });
    try {
      this.resizeObserver.observe(canvas, { box: "device-pixel-content-box" });
    } catch {
      this.resizeObserver.observe(canvas);
    }
  }

  // ---------------------------------------------------------------- data

  setCallbacks(callbacks: EngineCallbacks): void {
    this.callbacks = callbacks;
  }

  setOptions(options: Partial<EngineOptions>): void {
    this.options = { ...this.options, ...options };
    this.requestRender();
  }

  setRenderers(nodes: Record<string, NodeRenderer>, edges: Record<string, EdgeRenderer>): void {
    this.nodeRenderers = nodes;
    this.edgeRenderers = edges;
    this.invalidate();
  }

  /** Drops every cached display list and measurement (theme or font change). */
  invalidate(): void {
    this.version++;
    this.edgeCache.clear();
    this.rebuildIndex();
    this.requestRender();
  }

  setNodes(nodes: readonly FlowNode[]): void {
    if (nodes === this.nodes) return;
    this.nodes = nodes;
    // New data supersedes temporary positions, unless a gesture is still producing them.
    const mode = this.press?.mode;
    if (mode !== "drag" && mode !== "resize") this.overrides.clear();
    this.rebuildIndex();
    if (this.options.selectionMode === "props") {
      this.selNodes.clear();
      for (const node of nodes) if (node.selected) this.selNodes.add(node.id);
    }
    this.requestRender();
  }

  setEdges(edges: readonly FlowEdge[]): void {
    if (edges === this.edges) return;
    this.edges = edges;
    this.edgeById.clear();
    for (const edge of edges) this.edgeById.set(edge.id, edge);
    if (this.edgeCache.size > edges.length * 2 + 64) this.edgeCache.clear();
    if (this.options.selectionMode === "props") {
      this.selEdges.clear();
      for (const edge of edges) if (edge.selected) this.selEdges.add(edge.id);
    }
    this.requestRender();
  }

  getNodes(): FlowNode[] {
    return this.nodes.map((node) => {
      const selected = this.selNodes.has(node.id);
      return selected === (node.selected === true) ? node : { ...node, selected };
    });
  }

  getNode(id: string): FlowNode | undefined {
    const i = this.nodeIndex.get(id);
    return i === undefined ? undefined : this.nodes[i];
  }

  getEdges(): FlowEdge[] {
    return [...this.edges];
  }

  getEdge(id: string): FlowEdge | undefined {
    return this.edgeById.get(id);
  }

  // ----------------------------------------------------------- selection

  getSelection(): { nodes: string[]; edges: string[] } {
    return { nodes: [...this.selNodes], edges: [...this.selEdges] };
  }

  /** Programmatic selection: updates the view without firing selection callbacks. */
  setSelection(selection: { nodes?: readonly string[]; edges?: readonly string[] }): void {
    this.selNodes = new Set(selection.nodes ?? []);
    this.selEdges = new Set(selection.edges ?? []);
    this.requestRender();
  }

  /** Selection made by the user: updates, then reports what changed. */
  private select(nodes: Set<string>, edges: Set<string>): void {
    const nodeChanges: NodeChange[] = [];
    const edgeChanges: EdgeChange[] = [];
    for (const id of this.selNodes) if (!nodes.has(id)) nodeChanges.push({ id, type: "select", selected: false });
    for (const id of nodes) if (!this.selNodes.has(id)) nodeChanges.push({ id, type: "select", selected: true });
    for (const id of this.selEdges) if (!edges.has(id)) edgeChanges.push({ id, type: "select", selected: false });
    for (const id of edges) if (!this.selEdges.has(id)) edgeChanges.push({ id, type: "select", selected: true });
    if (nodeChanges.length === 0 && edgeChanges.length === 0) return;
    this.selNodes = nodes;
    this.selEdges = edges;
    this.requestRender();
    if (this.options.selectionMode === "props") {
      if (nodeChanges.length) this.callbacks.onNodesChange?.(nodeChanges);
      if (edgeChanges.length) this.callbacks.onEdgesChange?.(edgeChanges);
    }
    this.callbacks.onSelectionChange?.({
      nodes: [...nodes].map((id) => this.getNode(id)).filter((node): node is FlowNode => node !== undefined),
      edges: [...edges].map((id) => this.edgeById.get(id)).filter((edge): edge is FlowEdge => edge !== undefined),
    });
  }

  // -------------------------------------------------------------- layout

  private rendererOf(node: FlowNode): NodeRenderer | undefined {
    return this.nodeRenderers[node.type ?? "default"];
  }

  private edgeRendererOf(edge: FlowEdge): EdgeRenderer | undefined {
    return this.edgeRenderers[edge.type ?? "default"] ?? this.edgeRenderers["default"];
  }

  private cacheFor(node: FlowNode): NodeCache {
    let cache = this.nodeCache.get(node.data);
    if (!cache || cache.version !== this.version || cache.nodeWidth !== node.width || cache.nodeHeight !== node.height) {
      const renderer = this.rendererOf(node);
      const size = renderer ? renderer.measure(node) : { width: node.width ?? 150, height: node.height ?? 40 };
      cache = {
        version: this.version,
        nodeWidth: node.width,
        nodeHeight: node.height,
        width: size.width,
        height: size.height,
        list: null,
        selected: false,
        dragging: false,
        revision: undefined,
        handles: null,
      };
      this.nodeCache.set(node.data, cache);
    }
    return cache;
  }

  private rebuildIndex(): void {
    const nodes = this.nodes;
    const n = nodes.length;
    if (this.bx.length < n) {
      const capacity = Math.max(n, this.bx.length * 2);
      this.bx = new Float64Array(capacity);
      this.by = new Float64Array(capacity);
      this.bw = new Float64Array(capacity);
      this.bh = new Float64Array(capacity);
      this.stamp = new Uint32Array(capacity);
    }
    this.nodeIndex.clear();
    this.grid.clear();
    this.large = [];
    for (let i = 0; i < n; i++) {
      const node = nodes[i] as FlowNode;
      const cache = this.cacheFor(node);
      this.nodeIndex.set(node.id, i);
      this.bx[i] = node.position.x;
      this.by[i] = node.position.y;
      this.bw[i] = cache.width;
      this.bh[i] = cache.height;
      const cx0 = Math.floor(node.position.x / CELL);
      const cy0 = Math.floor(node.position.y / CELL);
      const cx1 = Math.floor((node.position.x + cache.width) / CELL);
      const cy1 = Math.floor((node.position.y + cache.height) / CELL);
      if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > MAX_CELLS_PER_NODE) {
        this.large.push(i);
        continue;
      }
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cy = cy0; cy <= cy1; cy++) {
          const key = cellKey(cx, cy);
          const bucket = this.grid.get(key);
          if (bucket) bucket.push(i);
          else this.grid.set(key, [i]);
        }
      }
    }
  }

  private overrideOf(i: number): Override | undefined {
    return this.overrides.size === 0 ? undefined : this.overrides.get((this.nodes[i] as FlowNode).id);
  }

  private nodeX(i: number): number {
    return this.overrideOf(i)?.x ?? (this.bx[i] as number);
  }

  private nodeY(i: number): number {
    return this.overrideOf(i)?.y ?? (this.by[i] as number);
  }

  private nodeW(i: number): number {
    return this.overrideOf(i)?.w ?? (this.bw[i] as number);
  }

  private nodeH(i: number): number {
    return this.overrideOf(i)?.h ?? (this.bh[i] as number);
  }

  /** The node as currently shown: temporary position and size applied. */
  private liveNode(i: number): FlowNode {
    const node = this.nodes[i] as FlowNode;
    const o = this.overrideOf(i);
    if (!o) return node;
    return { ...node, position: { x: o.x, y: o.y }, ...(o.w !== undefined ? { width: o.w } : {}), ...(o.h !== undefined ? { height: o.h } : {}) };
  }

  private orderOf(i: number): number {
    const node = this.nodes[i] as FlowNode;
    const z = node.zIndex ?? 0;
    const raised = z >= 0 && (this.selNodes.has(node.id) || this.press?.drag?.starts.has(node.id) === true);
    return z + (raised ? 1000 : 0);
  }

  /** Indices of nodes whose bounds intersect the flow-space rectangle. */
  private query(x0: number, y0: number, x1: number, y1: number, out: number[]): void {
    out.length = 0;
    const n = this.nodes.length;
    const test = (i: number) => {
      const x = this.bx[i] as number;
      const y = this.by[i] as number;
      if (x <= x1 && x + (this.bw[i] as number) >= x0 && y <= y1 && y + (this.bh[i] as number) >= y0) out.push(i);
    };
    const cx0 = Math.floor(x0 / CELL);
    const cy0 = Math.floor(y0 / CELL);
    const cx1 = Math.floor(x1 / CELL);
    const cy1 = Math.floor(y1 / CELL);
    const cells = (cx1 - cx0 + 1) * (cy1 - cy0 + 1);
    if (cells > n || cells > 20000) {
      for (let i = 0; i < n; i++) test(i);
    } else {
      const mark = ++this.stampValue;
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cy = cy0; cy <= cy1; cy++) {
          const bucket = this.grid.get(cellKey(cx, cy));
          if (!bucket) continue;
          for (const i of bucket) {
            if (this.stamp[i] === mark) continue;
            this.stamp[i] = mark;
            test(i);
          }
        }
      }
      for (const i of this.large) test(i);
    }
    // Overridden nodes have left their indexed position; test them where they are now.
    if (this.overrides.size > 0) {
      const seen = new Set(out);
      for (const [id, o] of this.overrides) {
        const i = this.nodeIndex.get(id);
        if (i === undefined) continue;
        const inside = o.x <= x1 && o.x + this.nodeW(i) >= x0 && o.y <= y1 && o.y + this.nodeH(i) >= y0;
        if (inside && !seen.has(i)) out.push(i);
        else if (!inside && seen.has(i)) out.splice(out.indexOf(i), 1);
      }
    }
  }

  // ------------------------------------------------------------ viewport

  getViewport(): Viewport {
    return { ...this.viewport };
  }

  getStats(): FrameStats {
    return this.stats;
  }

  setViewport(viewport: Viewport, options?: { duration?: number }): void {
    const target = { ...viewport, zoom: this.clampZoom(viewport.zoom) };
    cancelAnimationFrame(this.animation);
    const duration = options?.duration ?? 0;
    if (duration <= 0) {
      this.applyViewport(target);
      return;
    }
    const from = { ...this.viewport };
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.applyViewport({
        x: from.x + (target.x - from.x) * e,
        y: from.y + (target.y - from.y) * e,
        zoom: from.zoom + (target.zoom - from.zoom) * e,
      });
      if (t < 1 && !this.destroyed) this.animation = requestAnimationFrame(step);
    };
    this.animation = requestAnimationFrame(step);
  }

  private clampZoom(zoom: number): number {
    return Math.min(this.options.maxZoom, Math.max(this.options.minZoom, zoom));
  }

  private applyViewport(next: Viewport): void {
    if (next.zoom !== this.viewport.zoom) this.lastZoomChange = performance.now();
    this.viewport = next;
    this.callbacks.onViewportChange?.({ ...next });
    this.requestRender();
  }

  private zoomAt(px: number, py: number, zoom: number, duration = 0): void {
    const z = this.clampZoom(zoom);
    const k = z / this.viewport.zoom;
    this.setViewport({ x: px - (px - this.viewport.x) * k, y: py - (py - this.viewport.y) * k, zoom: z }, { duration });
  }

  zoomTo(zoom: number, options?: { duration?: number }): void {
    this.zoomAt(this.cssWidth / 2, this.cssHeight / 2, zoom, options?.duration ?? 0);
  }

  zoomIn(options?: { duration?: number }): void {
    this.zoomTo(this.viewport.zoom * 1.2, { duration: options?.duration ?? 200 });
  }

  zoomOut(options?: { duration?: number }): void {
    this.zoomTo(this.viewport.zoom / 1.2, { duration: options?.duration ?? 200 });
  }

  /** Bounding box of the given nodes (all when omitted), or null when there are none. */
  private boundsOf(ids?: readonly { id: string }[]): { x: number; y: number; width: number; height: number } | null {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const include = (i: number) => {
      x0 = Math.min(x0, this.nodeX(i));
      y0 = Math.min(y0, this.nodeY(i));
      x1 = Math.max(x1, this.nodeX(i) + this.nodeW(i));
      y1 = Math.max(y1, this.nodeY(i) + this.nodeH(i));
    };
    if (ids) {
      for (const { id } of ids) {
        const i = this.nodeIndex.get(id);
        if (i !== undefined) include(i);
      }
    } else {
      for (let i = 0; i < this.nodes.length; i++) include(i);
    }
    return x0 === Infinity ? null : { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) };
  }

  fitView(options: FitViewOptions = {}): void {
    const bounds = this.boundsOf(options.nodes);
    if (!bounds) return;
    const padding = options.padding ?? 0.1;
    const zoom = Math.min(
      options.maxZoom ?? this.options.maxZoom,
      Math.max(
        options.minZoom ?? this.options.minZoom,
        Math.min(this.cssWidth / (bounds.width * (1 + padding)), this.cssHeight / (bounds.height * (1 + padding))),
      ),
    );
    this.setViewport(
      { x: this.cssWidth / 2 - (bounds.x + bounds.width / 2) * zoom, y: this.cssHeight / 2 - (bounds.y + bounds.height / 2) * zoom, zoom },
      { duration: options.duration ?? 0 },
    );
  }

  /** Converts a client (page) coordinate into flow space. */
  screenToFlowPosition(point: XY): XY {
    const rect = this.canvas.getBoundingClientRect();
    return this.localToFlow(point.x - rect.left, point.y - rect.top);
  }

  flowToScreenPosition(point: XY): XY {
    const rect = this.canvas.getBoundingClientRect();
    return { x: point.x * this.viewport.zoom + this.viewport.x + rect.left, y: point.y * this.viewport.zoom + this.viewport.y + rect.top };
  }

  private localToFlow(x: number, y: number): XY {
    return { x: (x - this.viewport.x) / this.viewport.zoom, y: (y - this.viewport.y) / this.viewport.zoom };
  }

  setNodePositionOverrides(positions: ReadonlyMap<string, XY> | null): void {
    // Keep the entries of an active drag or resize; replace everything else.
    const keep = this.press?.drag?.starts;
    const resizing = this.press?.resize?.id;
    for (const id of [...this.overrides.keys()]) {
      if (!keep?.has(id) && id !== resizing) this.overrides.delete(id);
    }
    if (positions) for (const [id, p] of positions) this.overrides.set(id, { x: p.x, y: p.y });
    this.requestRender();
  }

  // ------------------------------------------------------------- picking

  private pickNode(flow: XY): number {
    const candidates: number[] = [];
    this.query(flow.x, flow.y, flow.x, flow.y, candidates);
    let best = -1;
    let bestOrder = -Infinity;
    for (const i of candidates) {
      const x = this.nodeX(i);
      const y = this.nodeY(i);
      if (flow.x < x || flow.y < y || flow.x > x + this.nodeW(i) || flow.y > y + this.nodeH(i)) continue;
      const order = this.orderOf(i);
      if (order > bestOrder || (order === bestOrder && i > best)) {
        best = i;
        bestOrder = order;
      }
    }
    return best;
  }

  private pickEdge(flow: XY): FlowEdge | null {
    const limit = EDGE_HIT_PX / this.viewport.zoom;
    let best: FlowEdge | null = null;
    let bestDistance = limit * limit;
    for (const entry of this.visibleEdges) {
      const d = distanceToPolylineSq(entry.geometry.points, flow.x, flow.y);
      if (d <= bestDistance) {
        bestDistance = d;
        best = entry.edge;
      }
    }
    return best;
  }

  /** Node (preferring foreground ones) or, failing that, edge under a point. */
  private pick(flow: XY): { nodeIndex: number; edge: FlowEdge | null } {
    let nodeIndex = this.pickNode(flow);
    let edge: FlowEdge | null = null;
    // Background nodes (negative z, e.g. zones) sit under edges.
    if (nodeIndex < 0 || ((this.nodes[nodeIndex] as FlowNode).zIndex ?? 0) < 0) {
      edge = this.pickEdge(flow);
      if (edge) nodeIndex = -1;
    }
    return { nodeIndex, edge };
  }

  private handlesOf(i: number): readonly HandleDef[] {
    const node = this.nodes[i] as FlowNode;
    const cache = this.cacheFor(node);
    if (!cache.handles) cache.handles = this.rendererOf(node)?.connectionHandles?.(node) ?? [];
    return cache.handles;
  }

  /** Nearest connection handle of `type` within `radius` flow units of a point. */
  private pickHandle(flow: XY, type: "source" | "target", radius: number): { nodeId: string; handle: HandleDef } | null {
    const candidates: number[] = [];
    this.query(flow.x - radius, flow.y - radius, flow.x + radius, flow.y + radius, candidates);
    let best: { nodeId: string; handle: HandleDef } | null = null;
    let bestDistance = radius * radius;
    for (const i of candidates) {
      const ox = this.nodeX(i);
      const oy = this.nodeY(i);
      for (const handle of this.handlesOf(i)) {
        if (handle.type !== type) continue;
        const dx = ox + handle.x - flow.x;
        const dy = oy + handle.y - flow.y;
        const d = dx * dx + dy * dy;
        if (d <= bestDistance) {
          bestDistance = d;
          best = { nodeId: (this.nodes[i] as FlowNode).id, handle };
        }
      }
    }
    return best;
  }

  private resizeSpecOf(i: number): ResizeSpec | null {
    const node = this.nodes[i] as FlowNode;
    return this.rendererOf(node)?.resize?.(node, { selected: true, dragging: false }) ?? null;
  }

  /** Rotation a renderer gives a node, about the node's centre in flow units. Null when unrotated. */
  private rotationOf(i: number): { sin: number; cos: number; cx: number; cy: number } | null {
    const node = this.nodes[i] as FlowNode;
    const degrees = this.rendererOf(node)?.rotation?.(node) ?? 0;
    if (degrees === 0) return null;
    const radians = (degrees * Math.PI) / 180;
    return {
      sin: Math.sin(radians),
      cos: Math.cos(radians),
      cx: this.nodeX(i) + this.nodeW(i) / 2,
      cy: this.nodeY(i) + this.nodeH(i) / 2,
    };
  }

  /** Resize grip of a selected node under a point: corners first, then sides. */
  private pickResize(point: XY): Press["resize"] | null {
    if (this.selNodes.size === 0 || this.selNodes.size > 64) return null;
    const grip = RESIZE_HANDLE_PX / 2 / this.viewport.zoom + 2 / this.viewport.zoom;
    const side = 4 / this.viewport.zoom;
    for (const id of this.selNodes) {
      const i = this.nodeIndex.get(id);
      if (i === undefined) continue;
      const spec = this.resizeSpecOf(i);
      if (!spec) continue;
      const x = this.nodeX(i);
      const y = this.nodeY(i);
      const w = this.nodeW(i);
      const h = this.nodeH(i);
      // The grips turn with the node, so test the pointer in the node's own unrotated frame.
      const rotation = this.rotationOf(i);
      let flow = point;
      if (rotation) {
        const qx = point.x - rotation.cx;
        const qy = point.y - rotation.cy;
        flow = {
          x: rotation.cx + qx * rotation.cos + qy * rotation.sin,
          y: rotation.cy - qx * rotation.sin + qy * rotation.cos,
        };
      }
      const nearLeft = Math.abs(flow.x - x);
      const nearRight = Math.abs(flow.x - (x + w));
      const nearTop = Math.abs(flow.y - y);
      const nearBottom = Math.abs(flow.y - (y + h));
      const insideX = flow.x >= x - grip && flow.x <= x + w + grip;
      const insideY = flow.y >= y - grip && flow.y <= y + h + grip;
      if (!insideX || !insideY) continue;
      const cornerX = nearLeft <= grip ? -1 : nearRight <= grip ? 1 : 0;
      const cornerY = nearTop <= grip ? -1 : nearBottom <= grip ? 1 : 0;
      const base = { id, x, y, w, h, spec, sin: rotation?.sin ?? 0, cos: rotation?.cos ?? 1 };
      if (cornerX !== 0 && cornerY !== 0) return { ...base, dirX: cornerX, dirY: cornerY };
      const sideX = nearLeft <= side ? -1 : nearRight <= side ? 1 : 0;
      const sideY = nearTop <= side ? -1 : nearBottom <= side ? 1 : 0;
      if (sideX !== 0 || sideY !== 0) return { ...base, dirX: sideX, dirY: sideX !== 0 ? 0 : sideY };
    }
    return null;
  }

  private controlsOf(entry: EdgeCache): readonly EdgeControl[] {
    const selected = this.selEdges.has(entry.edge.id);
    if (!selected) return [];
    if (!entry.controls) entry.controls = this.edgeRendererOf(entry.edge)?.controls?.(entry.edge, entry.geometry, { selected }) ?? [];
    return entry.controls;
  }

  private pickControl(flow: XY): Press["control"] | null {
    if (this.selEdges.size === 0) return null;
    for (const entry of this.visibleEdges) {
      for (const control of this.controlsOf(entry)) {
        const dx = control.x - flow.x;
        const dy = control.y - flow.y;
        const r = Math.max(control.radius, 6 / this.viewport.zoom);
        if (dx * dx + dy * dy <= r * r) {
          return { edge: entry.edge, controlId: control.id, labelX: entry.geometry.labelX, labelY: entry.geometry.labelY };
        }
      }
    }
    return null;
  }

  // --------------------------------------------------------- interaction

  private local(event: MouseEvent): XY {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private nodesOf(ids: Iterable<string>): FlowNode[] {
    const out: FlowNode[] = [];
    for (const id of ids) {
      const i = this.nodeIndex.get(id);
      if (i !== undefined) out.push(this.liveNode(i));
    }
    return out;
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === "touch") {
      this.touches.set(event.pointerId, this.local(event));
      if (this.touches.size === 2) {
        this.cancelPress();
        const [a, b] = [...this.touches.values()] as [XY, XY];
        this.pinch = { distance: Math.hypot(b.x - a.x, b.y - a.y) || 1, midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2, viewport: { ...this.viewport } };
        return;
      }
    }
    if (event.button !== 0 && event.button !== 1) return;
    cancelAnimationFrame(this.animation);
    const p = this.local(event);
    const flow = this.localToFlow(p.x, p.y);
    const press: Press = {
      pointerId: event.pointerId,
      button: event.button,
      startX: p.x,
      startY: p.y,
      startFlow: flow,
      viewport: { ...this.viewport },
      mode: "pending",
      shift: event.shiftKey,
      nodeIndex: -1,
      edge: null,
    };
    if (event.button === 0) {
      const resize = this.options.nodesDraggable ? this.pickResize(flow) : null;
      const control = resize ? null : this.pickControl(flow);
      const handle = resize || control || !this.options.nodesConnectable ? null : this.pickHandle(flow, "source", HANDLE_HIT);
      if (resize) press.resize = resize;
      else if (control) press.control = control;
      else if (handle) press.connect = { ...handle, to: flow, target: null };
      else {
        const hit = this.pick(flow);
        press.nodeIndex = hit.nodeIndex;
        press.edge = hit.edge;
      }
    }
    this.press = press;
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // Not every pointer can be captured (e.g. synthetic events); dragging still works inside the canvas.
    }
  };

  /** Decides what a press turns into once the pointer has moved far enough. */
  private beginGesture(press: Press, event: PointerEvent): void {
    if (press.resize) {
      press.mode = "resize";
    } else if (press.control) {
      press.mode = "control";
      this.callbacks.onEdgeControlDrag?.({ ...press.control, phase: "start", dx: 0, dy: 0 });
    } else if (press.connect) {
      press.mode = "connect";
    } else {
      const node = press.nodeIndex >= 0 ? (this.nodes[press.nodeIndex] as FlowNode) : null;
      if (press.button === 0 && press.shift && this.options.elementsSelectable) {
        // Shift always draws a selection box, even when the drag starts on a node.
        press.mode = "box";
        press.box = { ...press.startFlow };
      } else if (node && press.button === 0 && this.options.nodesDraggable && node.draggable !== false) {
        // Dragging an unselected node selects it first, as XY Flow does.
        if (this.options.elementsSelectable && !this.selNodes.has(node.id)) {
          const additive = event.ctrlKey || event.metaKey;
          this.select(new Set(additive ? [...this.selNodes, node.id] : [node.id]), additive ? new Set(this.selEdges) : new Set());
        }
        const ids = this.selNodes.has(node.id) ? [...this.selNodes] : [node.id];
        const starts = new Map<string, XY>();
        for (const id of ids) {
          const i = this.nodeIndex.get(id);
          if (i === undefined || (this.nodes[i] as FlowNode).draggable === false) continue;
          starts.set(id, { x: this.nodeX(i), y: this.nodeY(i) });
        }
        press.drag = { primary: node.id, starts };
        press.mode = "drag";
        this.callbacks.onNodeDragStart?.(event, this.liveNode(press.nodeIndex), this.nodesOf(starts.keys()));
      } else if (press.button === 0 && this.options.elementsSelectable && !this.options.panOnDrag && this.options.selectionOnDrag) {
        press.mode = "box";
        press.box = { ...press.startFlow };
      } else if (press.button === 1 || this.options.panOnDrag) {
        press.mode = "pan";
      } else {
        press.mode = "none";
      }
    }
    this.canvas.style.cursor = press.mode === "pan" || press.mode === "drag" ? "grabbing" : press.mode === "connect" ? "crosshair" : this.canvas.style.cursor;
  }

  private onPointerMove = (event: PointerEvent): void => {
    const p = this.local(event);
    if (event.pointerType === "touch" && this.touches.has(event.pointerId)) {
      this.touches.set(event.pointerId, p);
      if (this.pinch && this.touches.size === 2) {
        const [a, b] = [...this.touches.values()] as [XY, XY];
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        const start = this.pinch.viewport;
        const zoom = this.clampZoom((start.zoom * Math.hypot(b.x - a.x, b.y - a.y)) / this.pinch.distance);
        const k = zoom / start.zoom;
        this.applyViewport({ x: midX - (this.pinch.midX - start.x) * k, y: midY - (this.pinch.midY - start.y) * k, zoom });
        return;
      }
    }
    const press = this.press;
    if (!press) {
      this.updateHover(event, p);
      return;
    }
    const dx = p.x - press.startX;
    const dy = p.y - press.startY;
    if (press.mode === "pending") {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      this.beginGesture(press, event);
    }
    const zoom = this.viewport.zoom;
    const flow = this.localToFlow(p.x, p.y);

    if (press.mode === "drag" && press.drag) {
      const start = press.drag.starts.get(press.drag.primary) ?? { x: 0, y: 0 };
      let x = start.x + dx / zoom;
      let y = start.y + dy / zoom;
      const snap = this.options.snapGrid;
      if (snap) {
        x = Math.round(x / snap[0]) * snap[0];
        y = Math.round(y / snap[1]) * snap[1];
      }
      const moveX = x - start.x;
      const moveY = y - start.y;
      for (const [id, origin] of press.drag.starts) this.overrides.set(id, { x: origin.x + moveX, y: origin.y + moveY });
      const primary = this.nodeIndex.get(press.drag.primary);
      if (primary !== undefined) this.callbacks.onNodeDrag?.(event, this.liveNode(primary), this.nodesOf(press.drag.starts.keys()));
      this.requestRender();
    } else if (press.mode === "pan") {
      this.applyViewport({ x: press.viewport.x + dx, y: press.viewport.y + dy, zoom });
    } else if (press.mode === "box" && press.box) {
      press.box = flow;
      const x0 = Math.min(press.startFlow.x, flow.x);
      const y0 = Math.min(press.startFlow.y, flow.y);
      const x1 = Math.max(press.startFlow.x, flow.x);
      const y1 = Math.max(press.startFlow.y, flow.y);
      const hits: number[] = [];
      this.query(x0, y0, x1, y1, hits);
      const selected = new Set<string>();
      for (const i of hits) {
        // Only nodes fully inside the box, XY Flow's default selection mode.
        if (this.nodeX(i) >= x0 && this.nodeY(i) >= y0 && this.nodeX(i) + this.nodeW(i) <= x1 && this.nodeY(i) + this.nodeH(i) <= y1) {
          selected.add((this.nodes[i] as FlowNode).id);
        }
      }
      this.select(selected, new Set());
      this.requestRender();
    } else if (press.mode === "resize" && press.resize) {
      const r = press.resize;
      // Pointer movement along the node's own (possibly rotated) axes.
      const fx = (dx * r.cos + dy * r.sin) / zoom;
      const fy = (-dx * r.sin + dy * r.cos) / zoom;
      let { x, y, w, h } = r;
      if (r.dirX === 1) w = Math.max(r.spec.minWidth, r.w + fx);
      if (r.dirX === -1) {
        w = Math.max(r.spec.minWidth, r.w - fx);
        x = r.x + (r.w - w);
      }
      if (r.dirY === 1) h = Math.max(r.spec.minHeight, r.h + fy);
      if (r.dirY === -1) {
        h = Math.max(r.spec.minHeight, r.h - fy);
        y = r.y + (r.h - h);
      }
      this.overrides.set(r.id, { x, y, w, h });
      this.requestRender();
    } else if (press.mode === "control" && press.control) {
      this.callbacks.onEdgeControlDrag?.({ ...press.control, phase: "move", dx: dx / zoom, dy: dy / zoom });
    } else if (press.mode === "connect" && press.connect) {
      press.connect.to = flow;
      press.connect.target = this.pickHandle(flow, "target", this.options.connectionRadius);
      this.requestRender();
    }
  };

  private cancelPress(): void {
    const press = this.press;
    if (!press) return;
    this.press = null;
    if (press.mode === "drag" || press.mode === "resize") this.overrides.clear();
    this.canvas.style.cursor = "";
    this.requestRender();
  }

  private onPointerUp = (event: PointerEvent): void => {
    if (event.pointerType === "touch") {
      this.touches.delete(event.pointerId);
      if (this.touches.size < 2) this.pinch = null;
    }
    const press = this.press;
    if (!press || press.pointerId !== event.pointerId) return;
    this.press = null;
    this.canvas.style.cursor = "";
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    const cancelled = event.type === "pointercancel";
    this.requestRender();

    if (press.mode === "drag" && press.drag) {
      // The overrides stay until the host hands back nodes with the new positions.
      const moved = this.nodesOf(press.drag.starts.keys());
      const primary = this.nodeIndex.get(press.drag.primary);
      if (primary !== undefined) this.callbacks.onNodeDragStop?.(event, this.liveNode(primary), moved);
      if (cancelled) {
        this.overrides.clear();
        return;
      }
      const changes: NodeChange[] = moved.map((node) => ({ id: node.id, type: "position", position: { ...node.position }, dragging: false }));
      if (changes.length) this.callbacks.onNodesChange?.(changes);
      return;
    }
    if (press.mode === "resize" && press.resize) {
      const o = this.overrides.get(press.resize.id);
      if (!o || cancelled) {
        this.overrides.clear();
        return;
      }
      this.callbacks.onNodesChange?.([
        { id: press.resize.id, type: "dimensions", dimensions: { width: o.w ?? press.resize.w, height: o.h ?? press.resize.h }, resizing: false, setAttributes: true },
        { id: press.resize.id, type: "position", position: { x: o.x, y: o.y }, dragging: false },
      ]);
      return;
    }
    if (press.mode === "control" && press.control) {
      const p = this.local(event);
      const zoom = this.viewport.zoom;
      this.callbacks.onEdgeControlDrag?.({ ...press.control, phase: "end", dx: (p.x - press.startX) / zoom, dy: (p.y - press.startY) / zoom });
      return;
    }
    if (press.mode === "connect" && press.connect) {
      const { nodeId, handle, target } = press.connect;
      if (target && !cancelled) {
        this.callbacks.onConnect?.({ source: nodeId, sourceHandle: handle.id, target: target.nodeId, targetHandle: target.handle.id });
      }
      return;
    }
    if (press.mode !== "pending" || cancelled || press.button !== 0) return;

    // A press that never moved is a click.
    const node = press.nodeIndex >= 0 ? (this.nodes[press.nodeIndex] as FlowNode) : null;
    const edge = press.edge;
    const additive = event.ctrlKey || event.metaKey;
    const key = node ? `n:${node.id}` : edge ? `e:${edge.id}` : "pane";
    const now = performance.now();
    const isDouble = now - this.lastClick.time < DOUBLE_CLICK_MS && this.lastClick.key === key;
    this.lastClick = { time: isDouble ? 0 : now, key };

    if (this.options.elementsSelectable) {
      if (node) {
        if (additive) {
          const next = new Set(this.selNodes);
          if (next.has(node.id)) next.delete(node.id);
          else next.add(node.id);
          this.select(next, new Set(this.selEdges));
        } else {
          this.select(new Set([node.id]), new Set());
        }
      } else if (edge) {
        if (additive) {
          const next = new Set(this.selEdges);
          if (next.has(edge.id)) next.delete(edge.id);
          else next.add(edge.id);
          this.select(new Set(this.selNodes), next);
        } else {
          this.select(new Set(), new Set([edge.id]));
        }
      } else {
        this.select(new Set(), new Set());
      }
    }
    if (node) {
      this.callbacks.onNodeClick?.(event, node);
      if (isDouble) this.callbacks.onNodeDoubleClick?.(event, node);
    } else if (edge) {
      this.callbacks.onEdgeClick?.(event, edge);
    } else {
      this.callbacks.onPaneClick?.(event);
      if (isDouble && this.options.zoomOnDoubleClick) {
        const p = this.local(event);
        this.zoomAt(p.x, p.y, this.viewport.zoom * (event.shiftKey ? 0.5 : 2), 200);
      }
    }
  };

  private updateHover(event: PointerEvent, p: XY): void {
    const flow = this.localToFlow(p.x, p.y);
    let cursor = this.options.panOnDrag ? "grab" : "default";
    let nodeIndex = -1;
    let edge: FlowEdge | null = null;

    const resize = this.options.nodesDraggable ? this.pickResize(flow) : null;
    if (resize) {
      cursor = resize.dirX !== 0 && resize.dirY !== 0 ? (resize.dirX === resize.dirY ? "nwse-resize" : "nesw-resize") : resize.dirX !== 0 ? "ew-resize" : "ns-resize";
    } else if (this.pickControl(flow)) {
      cursor = "grab";
    } else {
      const hit = this.pick(flow);
      nodeIndex = hit.nodeIndex;
      edge = hit.edge;
      if (this.options.nodesConnectable && this.pickHandle(flow, "source", HANDLE_HIT)) cursor = "crosshair";
      else if (edge) cursor = "pointer";
      else if (nodeIndex >= 0) cursor = this.options.nodesDraggable && (this.nodes[nodeIndex] as FlowNode).draggable !== false ? "grab" : "default";
    }
    this.canvas.style.cursor = cursor;

    const node = nodeIndex >= 0 ? (this.nodes[nodeIndex] as FlowNode) : null;
    if ((node?.id ?? null) !== this.hoverNodeId) {
      const previous = this.hoverNodeId ? this.getNode(this.hoverNodeId) : undefined;
      if (previous) this.callbacks.onNodeMouseLeave?.(event, previous);
      this.hoverNodeId = node?.id ?? null;
      if (node) this.callbacks.onNodeMouseEnter?.(event, node, this.hoverInfo(nodeIndex, flow));
    } else if (node && this.callbacks.onNodeMouseMove) {
      this.callbacks.onNodeMouseMove(event, node, this.hoverInfo(nodeIndex, flow));
    }
    if ((edge?.id ?? null) !== this.hoverEdgeId) {
      const previous = this.hoverEdgeId ? this.edgeById.get(this.hoverEdgeId) : undefined;
      if (previous) this.callbacks.onEdgeMouseLeave?.(event, previous);
      this.hoverEdgeId = edge?.id ?? null;
      if (edge) this.callbacks.onEdgeMouseEnter?.(event, edge);
    }
    if (!node && !edge) this.callbacks.onPaneMouseMove?.(event);
  }

  private hoverInfo(i: number, flow: XY): NodeHoverInfo {
    const node = this.nodes[i] as FlowNode;
    const x = flow.x - this.nodeX(i);
    const y = flow.y - this.nodeY(i);
    return { x, y, region: this.rendererOf(node)?.hitRegion?.(node, x, y) ?? null };
  }

  private onPointerLeave = (event: PointerEvent): void => {
    if (this.press) return;
    const node = this.hoverNodeId ? this.getNode(this.hoverNodeId) : undefined;
    const edge = this.hoverEdgeId ? this.edgeById.get(this.hoverEdgeId) : undefined;
    this.hoverNodeId = null;
    this.hoverEdgeId = null;
    if (node) this.callbacks.onNodeMouseLeave?.(event, node);
    if (edge) this.callbacks.onEdgeMouseLeave?.(event, edge);
  };

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    cancelAnimationFrame(this.animation);
    const p = this.local(event);
    const unit = event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002;
    const factor = Math.pow(2, -event.deltaY * unit * (event.ctrlKey ? 10 : 1));
    this.zoomAt(p.x, p.y, this.viewport.zoom * factor);
  };

  /** The native event is left alone so a host menu can open on it. */
  private onContextMenu = (event: MouseEvent): void => {
    const p = this.local(event);
    const hit = this.pick(this.localToFlow(p.x, p.y));
    if (hit.nodeIndex >= 0) this.callbacks.onNodeContextMenu?.(event, this.nodes[hit.nodeIndex] as FlowNode);
    else if (hit.edge) this.callbacks.onEdgeContextMenu?.(event, hit.edge);
    else this.callbacks.onPaneContextMenu?.(event);
  };

  private onContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.callbacks.onContextLost?.();
  };

  private onContextRestored = (): void => {
    this.batch = new Batch(this.gl, this.atlas.size);
    this.atlas.reset();
    this.contextLost = false;
    this.callbacks.onContextRestored?.();
    this.requestRender();
  };

  private onFontsLoaded = (): void => {
    clearTextCaches();
    this.atlas.reset();
    this.invalidate();
  };

  // ----------------------------------------------------------- rendering

  requestRender(): void {
    if (this.raf || this.destroyed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render(false);
    });
  }

  private s = 1;
  private tx = 0;
  private ty = 0;
  /** Rotation applied to everything emitted until reset: pivot (device px), sin, cos. */
  private rotX = 0;
  private rotY = 0;
  private rotSin = 0;
  private rotCos = 1;

  private emitRect(x: number, y: number, w: number, h: number, fill: RGBA, stroke: RGBA, sw: number, r: readonly [number, number, number, number], dash: number): void {
    const s = this.s;
    const pw = w * s;
    const ph = h * s;
    if (pw < 0.3 && ph < 0.3) return;
    const x0 = Math.round(x * s + this.tx);
    const y0 = Math.round(y * s + this.ty);
    let x1 = Math.round((x + w) * s + this.tx);
    let y1 = Math.round((y + h) * s + this.ty);
    if (this.rotSin === 0 && (x1 < 0 || y1 < 0 || x0 > this.deviceWidth || y0 > this.deviceHeight)) return;
    // Sub-pixel boxes keep one device pixel and fade by their true coverage instead.
    let coverage = 1;
    if (x1 <= x0) {
      x1 = x0 + 1;
      coverage *= Math.min(1, pw);
    }
    if (y1 <= y0) {
      y1 = y0 + 1;
      coverage *= Math.min(1, ph);
    }
    if (coverage < 0.08) return;
    // Same rule as CSS: shrink all radii together when two on one side would overlap.
    const bw = x1 - x0;
    const bh = y1 - y0;
    const fit = Math.min(
      1,
      bw / Math.max((r[0] + r[1]) * s, 1e-6),
      bw / Math.max((r[3] + r[2]) * s, 1e-6),
      bh / Math.max((r[0] + r[3]) * s, 1e-6),
      bh / Math.max((r[1] + r[2]) * s, 1e-6),
    );
    const rs = s * fit;
    let strokePx = 0;
    let strokeAlpha = 1;
    if (sw > 0) {
      strokePx = Math.max(1, Math.round(sw * s));
      strokeAlpha = Math.max(0.3, Math.min(1, sw * s));
    }
    const o = this.batch.next();
    const data = this.batch.data;
    data[o] = x0;
    data[o + 1] = y0;
    data[o + 2] = x1;
    data[o + 3] = y1;
    data[o + 4] = fill[0];
    data[o + 5] = fill[1];
    data[o + 6] = fill[2];
    data[o + 7] = fill[3] * coverage;
    data[o + 8] = stroke[0];
    data[o + 9] = stroke[1];
    data[o + 10] = stroke[2];
    data[o + 11] = stroke[3] * strokeAlpha * coverage;
    data[o + 12] = r[2] * rs;
    data[o + 13] = r[1] * rs;
    data[o + 14] = r[3] * rs;
    data[o + 15] = r[0] * rs;
    data[o + 16] = MODE_RECT;
    data[o + 17] = strokePx;
    data[o + 18] = 1;
    data[o + 19] = dash * s;
    data[o + 20] = this.rotX;
    data[o + 21] = this.rotY;
    data[o + 22] = this.rotSin;
    data[o + 23] = this.rotCos;
  }

  private emitQuad(mode: number, x0: number, y0: number, x1: number, y1: number, color: RGBA, alpha: number, e0: number, e1: number, e2: number, e3: number, p1: number, pad: number): number {
    const o = this.batch.next();
    const data = this.batch.data;
    data[o] = x0;
    data[o + 1] = y0;
    data[o + 2] = x1;
    data[o + 3] = y1;
    data[o + 4] = color[0];
    data[o + 5] = color[1];
    data[o + 6] = color[2];
    data[o + 7] = color[3] * alpha;
    data[o + 8] = 0;
    data[o + 9] = 0;
    data[o + 10] = 0;
    data[o + 11] = 0;
    data[o + 12] = e0;
    data[o + 13] = e1;
    data[o + 14] = e2;
    data[o + 15] = e3;
    data[o + 16] = mode;
    data[o + 17] = p1;
    data[o + 18] = pad;
    data[o + 19] = 0;
    data[o + 20] = this.rotX;
    data[o + 21] = this.rotY;
    data[o + 22] = this.rotSin;
    data[o + 23] = this.rotCos;
    return o;
  }

  private emitList(list: readonly Cmd[], ox: number, oy: number): void {
    const s = this.s;
    const rotated = this.rotSin !== 0;
    const budget = this.exporting ? Infinity : RASTER_BUDGET;
    for (const c of list) {
      if (c.k === 0) {
        this.emitRect(ox + c.x, oy + c.y, c.w, c.h, c.fill, c.stroke, c.sw, c.r, c.dash);
      } else if (c.k === 1) {
        const px = c.font.size * s;
        if (px < GONE_PX) continue;
        if (px < GREEK_PX) {
          const bar = c.font.size * 0.36;
          const radius = bar / 2;
          const faded: RGBA = [c.color[0], c.color[1], c.color[2], c.color[3] * 0.32];
          this.emitRect(ox + c.x, oy + c.y - bar / 2, c.width, bar, faded, faded, 0, [radius, radius, radius, radius], 0);
          continue;
        }
        const entry = this.atlas.text(c.str, c.font, this.textScale, budget, c.color, c.bg);
        if (!entry) continue;
        const ratio = s / entry.scale;
        const metrics = fontMetrics(c.font);
        const baseline = oy + c.y + (metrics.ascent - metrics.descent) / 2;
        const x0 = Math.round((ox + c.x) * s + this.tx) - ratio;
        const y0 = Math.round(baseline * s + this.ty) - entry.baseline * ratio;
        const x1 = x0 + entry.w * ratio;
        const y1 = y0 + entry.h * ratio;
        if (!rotated && (x1 < 0 || y1 < 0 || x0 > this.deviceWidth || y0 > this.deviceHeight)) continue;
        this.emitQuad(MODE_TEXT, x0, y0, x1, y1, c.color, 1, entry.x, entry.y, entry.x + entry.w, entry.y + entry.h, entry.opaque ? 1 : 0, 0);
      } else if (c.k === 3) {
        const x0 = (ox + c.x) * s + this.tx;
        const y0 = (oy + c.y) * s + this.ty;
        const blur = c.blur * s;
        if (blur < 0.75) continue;
        const r = Math.min(c.r * s, (c.w * s) / 2, (c.h * s) / 2);
        this.emitQuad(MODE_SHADOW, x0, y0, x0 + c.w * s, y0 + c.h * s, c.color, 1, r, r, r, r, blur, blur);
      } else {
        const px = c.size * s;
        if (px < 5) continue;
        const entry = this.atlas.icon(c.icon, px);
        if (!entry) continue;
        const x0 = Math.round((ox + c.x) * s + this.tx) - 1;
        const y0 = Math.round((oy + c.y) * s + this.ty) - 1;
        this.emitQuad(MODE_TEXT, x0, y0, x0 + entry.w, y0 + entry.h, c.color, 1, entry.x, entry.y, entry.x + entry.w, entry.y + entry.h, 0, 0);
      }
    }
  }

  /** Display list of a node in its data state (cached) or its live, overridden state. */
  private listFor(i: number, selected: boolean, dragging: boolean): Cmd[] | null {
    const node = this.nodes[i] as FlowNode;
    const renderer = this.rendererOf(node);
    if (!renderer) return null;
    const o = this.overrideOf(i);
    if (o && (o.w !== undefined || o.h !== undefined)) {
      // Mid-resize: the size changes every frame, so draw without caching.
      const recorder = new Recorder();
      renderer.draw(this.liveNode(i), recorder, { selected, dragging });
      return recorder.cmds;
    }
    const cache = this.cacheFor(node);
    const revision = renderer.version?.(node);
    if (!cache.list || cache.selected !== selected || cache.dragging !== dragging || cache.revision !== revision) {
      const recorder = new Recorder();
      renderer.draw(node, recorder, { selected, dragging });
      cache.list = recorder.cmds;
      cache.selected = selected;
      cache.dragging = dragging;
      cache.revision = revision;
    }
    return cache.list;
  }

  private emitNode(i: number): void {
    const node = this.nodes[i] as FlowNode;
    const renderer = this.rendererOf(node);
    if (!renderer) return;
    const selected = this.selNodes.has(node.id);
    const dragging = this.press?.drag?.starts.has(node.id) === true;
    const x = this.nodeX(i);
    const y = this.nodeY(i);
    const w = this.nodeW(i);
    const h = this.nodeH(i);
    // Far zoomed out a node is only a few pixels: draw one flat chip instead of
    // replaying a display list whose parts are all smaller than a pixel.
    if (renderer.lodColor && Math.min(w, h) * this.s < LOD_CHIP_PX) {
      const color = renderer.lodColor(node, { selected, dragging });
      const radius = Math.min(w, h) * 0.12;
      this.emitRect(x, y, w, h, color, color, 0, [radius, radius, radius, radius], 0);
      return;
    }
    const list = this.listFor(i, selected, dragging);
    if (!list) return;
    const degrees = renderer.rotation?.(node) ?? 0;
    if (degrees !== 0) {
      const radians = (degrees * Math.PI) / 180;
      this.rotX = (x + w / 2) * this.s + this.tx;
      this.rotY = (y + h / 2) * this.s + this.ty;
      this.rotSin = Math.sin(radians);
      this.rotCos = Math.cos(radians);
    }
    this.emitList(list, x, y);
    this.rotX = 0;
    this.rotY = 0;
    this.rotSin = 0;
    this.rotCos = 1;
  }

  private endpoint(node: FlowNode, index: number, handleId: string | null | undefined, kind: "source" | "target"): HandlePosition {
    const local = this.rendererOf(node)?.handle?.(node, handleId, kind) ?? {
      x: kind === "source" ? this.nodeW(index) : 0,
      y: this.nodeH(index) / 2,
      side: kind === "source" ? ("right" as const) : ("left" as const),
    };
    return { x: local.x + this.nodeX(index), y: local.y + this.nodeY(index), side: local.side };
  }

  /** Cached routing for an edge, recomputed when either endpoint moved or changed. */
  private entryFor(edge: FlowEdge): EdgeCache | null {
    const si = this.nodeIndex.get(edge.source);
    const ti = this.nodeIndex.get(edge.target);
    if (si === undefined || ti === undefined) return null;
    const source = this.nodes[si] as FlowNode;
    const target = this.nodes[ti] as FlowNode;
    const sx = this.nodeX(si);
    const sy = this.nodeY(si);
    const tx = this.nodeX(ti);
    const ty = this.nodeY(ti);
    let entry = this.edgeCache.get(edge.id);
    if (!entry || entry.version !== this.version || entry.edge !== edge || entry.source !== source || entry.target !== target || entry.sx !== sx || entry.sy !== sy || entry.tx !== tx || entry.ty !== ty) {
      const renderer = this.edgeRendererOf(edge);
      const center = renderer?.center?.(edge);
      const a = this.endpoint(source, si, edge.sourceHandle, "source");
      const b = this.endpoint(target, ti, edge.targetHandle, "target");
      entry = {
        source, target, sx, sy, tx, ty, edge, version: this.version,
        geometry: smoothStepGeometry({
          source: a, sourceSide: a.side, target: b, targetSide: b.side,
          centerX: center?.x, centerY: center?.y,
          borderRadius: renderer?.borderRadius ?? 5,
        }),
        decoration: null,
        controls: null,
        decorationSelected: false,
      };
      this.edgeCache.set(edge.id, entry);
    }
    return entry;
  }

  private collectEdges(x0: number, y0: number, x1: number, y1: number): void {
    const visible = this.visibleEdges;
    visible.length = 0;
    for (const edge of this.edges) {
      const si = this.nodeIndex.get(edge.source);
      const ti = this.nodeIndex.get(edge.target);
      if (si === undefined || ti === undefined) continue;
      // Cheap reject on the two node boxes (plus routing slack) before any geometry work.
      const pad = 60;
      const sx = this.nodeX(si);
      const sy = this.nodeY(si);
      const tx = this.nodeX(ti);
      const ty = this.nodeY(ti);
      const center = this.edgeRendererOf(edge)?.center?.(edge);
      if (
        center?.x === undefined && center?.y === undefined &&
        (Math.max(sx + this.nodeW(si), tx + this.nodeW(ti)) + pad < x0 || Math.min(sx, tx) - pad > x1 ||
          Math.max(sy + this.nodeH(si), ty + this.nodeH(ti)) + pad < y0 || Math.min(sy, ty) - pad > y1)
      ) continue;
      const entry = this.entryFor(edge);
      if (entry) visible.push(entry);
    }
  }

  private edgeStyle(edge: FlowEdge): EdgeStyle {
    const renderer = this.edgeRendererOf(edge);
    return renderer ? renderer.style(edge, { selected: this.selEdges.has(edge.id) }) : { color: [0.6, 0.6, 0.65, 1], width: 1 };
  }

  private emitPolyline(pts: Float32Array, color: RGBA, widthFlow: number): void {
    const s = this.s;
    const width = widthFlow * s;
    const half = Math.max(width, 1) / 2;
    // Thinner than a pixel: keep one pixel and fade by coverage, as an SVG stroke would.
    const alpha = Math.max(0.06, Math.min(1, width));
    const last = pts.length - 2;
    let ax = (pts[0] as number) * s + this.tx;
    let ay = (pts[1] as number) * s + this.ty;
    for (let i = 2; i < pts.length; i += 2) {
      const bx = (pts[i] as number) * s + this.tx;
      const by = (pts[i + 1] as number) * s + this.ty;
      // Merge steps shorter than ~1.5px (corner arcs when zoomed out) into one segment.
      if (i < last && Math.abs(bx - ax) + Math.abs(by - ay) < 1.5) continue;
      const fromX = ax;
      const fromY = ay;
      ax = bx;
      ay = by;
      const x0 = Math.min(fromX, bx);
      const x1 = Math.max(fromX, bx);
      const y0 = Math.min(fromY, by);
      const y1 = Math.max(fromY, by);
      if (x1 < -half || y1 < -half || x0 > this.deviceWidth + half || y0 > this.deviceHeight + half) continue;
      this.emitQuad(MODE_LINE, x0, y0, x1, y1, color, alpha, fromX, fromY, bx, by, half, half + 1);
    }
  }

  private emitEdges(): void {
    const s = this.s;
    for (const entry of this.visibleEdges) {
      const style = this.edgeStyle(entry.edge);
      const pts = entry.geometry.points;
      this.emitPolyline(pts, style.color, style.width);

      const dash = style.dash;
      if (dash && dash.width * s >= 0.75 && !this.exporting) {
        // Marching dashes: the phase advances with time, so keep rendering.
        this.animating = true;
        const period = (dash.length + dash.gap) * s;
        const phase = (((this.frameTime / 1000) * dash.speed) % (dash.length + dash.gap)) * s;
        const dashHalf = Math.max(dash.width * s, 1) / 2;
        let travelled = 0;
        for (let i = 2; i < pts.length; i += 2) {
          const px = (pts[i - 2] as number) * s + this.tx;
          const py = (pts[i - 1] as number) * s + this.ty;
          const qx = (pts[i] as number) * s + this.tx;
          const qy = (pts[i + 1] as number) * s + this.ty;
          const o = this.emitQuad(MODE_DASH, Math.min(px, qx), Math.min(py, qy), Math.max(px, qx), Math.max(py, qy), dash.color, 1, px, py, qx, qy, dashHalf, dashHalf + 1);
          const data = this.batch.data;
          data[o + 8] = dash.length * s;
          data[o + 9] = period;
          data[o + 10] = phase;
          data[o + 19] = travelled;
          travelled += Math.hypot(qx - px, qy - py);
        }
      }
    }
  }

  private decorationOf(entry: EdgeCache): Cmd[] | null {
    const renderer = this.edgeRendererOf(entry.edge);
    if (!renderer?.decorate) return null;
    const selected = this.selEdges.has(entry.edge.id);
    if (!entry.decoration || entry.decorationSelected !== selected) {
      const recorder = new Recorder();
      renderer.decorate(entry.edge, entry.geometry, recorder, { selected });
      entry.decoration = recorder.cmds;
      entry.controls = null;
      entry.decorationSelected = selected;
    }
    return entry.decoration;
  }

  private emitEdgeDecorations(): void {
    if (this.viewport.zoom < this.options.edgeLabelMinZoom) return;
    for (const entry of this.visibleEdges) {
      const list = this.decorationOf(entry);
      if (list) this.emitList(list, 0, 0);
    }
  }

  /** Resize outlines and grips, the connection being dragged, and the selection box. */
  private emitInteraction(): void {
    const zoom = this.viewport.zoom;
    if (this.selNodes.size > 0 && this.selNodes.size <= 64 && this.options.nodesDraggable && !this.exporting) {
      for (const id of this.selNodes) {
        const i = this.nodeIndex.get(id);
        if (i === undefined) continue;
        const spec = this.resizeSpecOf(i);
        if (!spec) continue;
        const x = this.nodeX(i);
        const y = this.nodeY(i);
        const w = this.nodeW(i);
        const h = this.nodeH(i);
        const line = 1 / zoom;
        // Turn the outline and grips with the node so they sit on its real corners.
        const rotation = this.rotationOf(i);
        if (rotation) {
          this.rotX = rotation.cx * this.s + this.tx;
          this.rotY = rotation.cy * this.s + this.ty;
          this.rotSin = rotation.sin;
          this.rotCos = rotation.cos;
        }
        this.emitRect(x, y, w, h, [0, 0, 0, 0], spec.color, line, NO_RADIUS, 0);
        const size = RESIZE_HANDLE_PX / zoom;
        const r = size / 2;
        for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]] as const) {
          this.emitRect(cx - r, cy - r, size, size, spec.handleFill, spec.color, 2 / zoom, [r, r, r, r], 0);
        }
        this.rotX = 0;
        this.rotY = 0;
        this.rotSin = 0;
        this.rotCos = 1;
      }
    }

    const connect = this.press?.mode === "connect" ? this.press.connect : undefined;
    if (connect) {
      const i = this.nodeIndex.get(connect.nodeId);
      if (i !== undefined) {
        const from = this.endpoint(this.nodes[i] as FlowNode, i, connect.handle.id, "source");
        let to: XY = connect.to;
        let toSide: Side = OPPOSITE[from.side];
        if (connect.target) {
          const ti = this.nodeIndex.get(connect.target.nodeId);
          if (ti !== undefined) {
            const anchor = this.endpoint(this.nodes[ti] as FlowNode, ti, connect.target.handle.id, "target");
            to = anchor;
            toSide = anchor.side;
          }
        }
        const geometry = smoothStepGeometry({ source: from, sourceSide: from.side, target: to, targetSide: toSide, borderRadius: 5 });
        this.emitPolyline(geometry.points, CONNECTION_LINE, 1);
      }
    }

    const press = this.press;
    if (press?.mode === "box" && press.box) {
      const x0 = Math.min(press.startFlow.x, press.box.x);
      const y0 = Math.min(press.startFlow.y, press.box.y);
      this.emitRect(x0, y0, Math.abs(press.box.x - press.startFlow.x), Math.abs(press.box.y - press.startFlow.y), SELECTION_FILL, SELECTION_STROKE, 1 / zoom, NO_RADIUS, 0);
    }
  }

  private visibleNodes: number[] = [];
  /** Set during a frame when something on screen needs continuous redraws. */
  private animating = false;
  private frameTime = 0;

  private render(retried: boolean): void {
    if (this.destroyed || this.contextLost) return;
    const started = performance.now();
    if (!this.exporting) {
      const dpr = window.devicePixelRatio || 1;
      if (dpr !== this.dpr) {
        // Monitor or browser-zoom change; the ResizeObserver will follow with exact sizes.
        this.dpr = dpr;
        this.deviceWidth = Math.max(1, Math.round(this.cssWidth * dpr));
        this.deviceHeight = Math.max(1, Math.round(this.cssHeight * dpr));
      }
    }
    if (this.canvas.width !== this.deviceWidth || this.canvas.height !== this.deviceHeight) {
      this.canvas.width = this.deviceWidth;
      this.canvas.height = this.deviceHeight;
    }

    const { x, y, zoom } = this.viewport;
    const dpr = this.dpr;
    this.s = zoom * dpr;
    this.tx = Math.round(x * dpr);
    this.ty = Math.round(y * dpr);

    // Text is rasterised at the zoom the view settles on; while zooming, the
    // previous rasterisation is stretched (as browsers do with HTML layers).
    if (this.textScale !== this.s) {
      if (this.exporting || this.textScale === 0 || started - this.lastZoomChange >= TEXT_SETTLE_MS) {
        this.textScale = this.s;
      } else if (!this.settleTimer) {
        this.settleTimer = setTimeout(() => {
          this.settleTimer = null;
          this.requestRender();
        }, TEXT_SETTLE_MS);
      }
    }

    const margin = 24 / zoom;
    const x0 = -x / zoom - margin;
    const y0 = -y / zoom - margin;
    const x1 = (this.cssWidth - x) / zoom + margin;
    const y1 = (this.cssHeight - y) / zoom + margin;

    this.batch.begin();
    this.atlas.beginFrame();
    this.animating = false;
    this.frameTime = started;

    const visible = this.visibleNodes;
    this.query(x0, y0, x1, y1, visible);
    const orders = new Float64Array(visible.length);
    const sorted = visible.map((index, k) => {
      orders[k] = this.orderOf(index);
      return k;
    });
    sorted.sort((a, b) => (orders[a] as number) - (orders[b] as number) || (visible[a] as number) - (visible[b] as number));

    this.collectEdges(x0, y0, x1, y1);

    let k = 0;
    for (; k < sorted.length; k++) {
      const slot = sorted[k] as number;
      if ((orders[slot] as number) >= 0) break;
      this.emitNode(visible[slot] as number);
    }
    this.emitEdges();
    for (; k < sorted.length; k++) this.emitNode(visible[sorted[k] as number] as number);
    this.emitEdgeDecorations();
    this.emitInteraction();

    if (this.atlas.full && !retried) {
      // Out of atlas space: drop everything cached and redraw what is on screen now.
      this.atlas.reset();
      this.render(true);
      return;
    }

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.batch.texture);
    this.atlas.upload(gl);
    this.batch.flush(this.deviceWidth, this.deviceHeight);
    if (this.exporting) return;

    if (this.atlas.rasterised >= RASTER_BUDGET || this.animating) this.requestRender();

    this.stats = {
      frameMs: performance.now() - started,
      instances: this.batch.count,
      visibleNodes: visible.length,
      visibleEdges: this.visibleEdges.length,
      totalNodes: this.nodes.length,
      totalEdges: this.edges.length,
    };
    this.callbacks.onFrame?.(this.viewport, this.stats);
  }

  // -------------------------------------------------------------- export

  /** Renders the whole diagram off-screen and returns it as a PNG data URL. */
  toPng(options: ImageExportOptions = {}): string {
    const bounds = this.boundsOf();
    if (!bounds) throw new Error("thoth-flow: nothing to export");
    const padding = options.padding ?? 40;
    const width = bounds.width + padding * 2;
    const height = bounds.height + padding * 2;
    // Stay inside what browsers allow for a single canvas.
    const scale = Math.min(options.scale ?? 1, MAX_EXPORT_PX / width, MAX_EXPORT_PX / height);

    const saved = { viewport: this.viewport, cssWidth: this.cssWidth, cssHeight: this.cssHeight, deviceWidth: this.deviceWidth, deviceHeight: this.deviceHeight, dpr: this.dpr, textScale: this.textScale, press: this.press, selNodes: this.selNodes, selEdges: this.selEdges };
    const output = document.createElement("canvas");
    this.exporting = true;
    try {
      this.press = null;
      this.selNodes = new Set();
      this.selEdges = new Set();
      this.dpr = 1;
      this.cssWidth = width * scale;
      this.cssHeight = height * scale;
      this.deviceWidth = Math.max(1, Math.round(width * scale));
      this.deviceHeight = Math.max(1, Math.round(height * scale));
      this.viewport = { x: (padding - bounds.x) * scale, y: (padding - bounds.y) * scale, zoom: scale };
      this.edgeCache.clear();
      this.render(false);

      output.width = this.deviceWidth;
      output.height = this.deviceHeight;
      const ctx = output.getContext("2d");
      if (!ctx) throw new Error("thoth-flow: 2D canvas is unavailable");
      if (options.backgroundColor) {
        ctx.fillStyle = options.backgroundColor;
        ctx.fillRect(0, 0, output.width, output.height);
      }
      // Must happen in the same task as the draw: the GL buffer is not preserved.
      ctx.drawImage(this.canvas, 0, 0);
    } finally {
      Object.assign(this, saved);
      this.exporting = false;
      this.edgeCache.clear();
      this.requestRender();
    }
    return output.toDataURL("image/png");
  }

  /** Builds a vector SVG of the whole diagram from the same display lists the GPU draws. */
  toSvg(options: ImageExportOptions = {}): string {
    const bounds = this.boundsOf();
    if (!bounds) throw new Error("thoth-flow: nothing to export");
    const padding = options.padding ?? 40;
    const width = bounds.width + padding * 2;
    const height = bounds.height + padding * 2;
    const order = this.nodes.map((_, i) => i).sort((a, b) => ((this.nodes[a] as FlowNode).zIndex ?? 0) - ((this.nodes[b] as FlowNode).zIndex ?? 0) || a - b);

    const nodeMarkup = (i: number): string => {
      const node = this.nodes[i] as FlowNode;
      const renderer = this.rendererOf(node);
      if (!renderer) return "";
      const recorder = new Recorder();
      renderer.draw(node, recorder, { selected: false, dragging: false });
      const body = commandsToSvg(recorder.cmds, this.nodeX(i), this.nodeY(i));
      const degrees = renderer.rotation?.(node) ?? 0;
      if (degrees === 0) return body;
      return `<g transform="rotate(${degrees} ${this.nodeX(i) + this.nodeW(i) / 2} ${this.nodeY(i) + this.nodeH(i) / 2})">${body}</g>`;
    };

    let below = "";
    let above = "";
    for (const i of order) {
      if (((this.nodes[i] as FlowNode).zIndex ?? 0) < 0) below += nodeMarkup(i);
      else above += nodeMarkup(i);
    }
    let lines = "";
    let labels = "";
    const savedSelection = this.selEdges;
    this.selEdges = new Set();
    for (const edge of this.edges) {
      const entry = this.entryFor(edge);
      if (!entry) continue;
      const style = this.edgeStyle(edge);
      lines += polylineToSvg(entry.geometry.points, style.color, style.width);
      const renderer = this.edgeRendererOf(edge);
      if (renderer?.decorate) {
        const recorder = new Recorder();
        renderer.decorate(edge, entry.geometry, recorder, { selected: false });
        labels += commandsToSvg(recorder.cmds, 0, 0);
      }
    }
    this.selEdges = savedSelection;

    const background = options.backgroundColor ? `<rect x="${bounds.x - padding}" y="${bounds.y - padding}" width="${width}" height="${height}" fill="${options.backgroundColor}"/>` : "";
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${bounds.x - padding} ${bounds.y - padding} ${width} ${height}">` +
      background + below + lines + above + labels +
      "</svg>"
    );
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.animation);
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.resizeObserver.disconnect();
    const canvas = this.canvas;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointercancel", this.onPointerUp);
    canvas.removeEventListener("pointerleave", this.onPointerLeave);
    canvas.removeEventListener("wheel", this.onWheel);
    canvas.removeEventListener("contextmenu", this.onContextMenu);
    canvas.removeEventListener("webglcontextlost", this.onContextLost);
    canvas.removeEventListener("webglcontextrestored", this.onContextRestored);
    document.fonts?.removeEventListener?.("loadingdone", this.onFontsLoaded);
    // The GL context is released with the canvas element. Forcing loseContext()
    // here would break React StrictMode, which mounts effects twice on one canvas.
  }
}
