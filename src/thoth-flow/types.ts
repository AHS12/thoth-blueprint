/**
 * Public types for thoth-flow.
 *
 * The node / edge / change / connection shapes are deliberately structurally
 * compatible with @xyflow/react, so the same application state (and helpers
 * such as `applyNodeChanges`) can drive either renderer.
 * This folder must not import anything from the host application.
 */

export interface XY {
  x: number;
  y: number;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export type Side = "left" | "right" | "top" | "bottom";

/** Non-premultiplied colour, every channel 0..1. */
export type RGBA = readonly [number, number, number, number];

export interface FlowNode {
  id: string;
  type?: string | undefined;
  position: XY;
  width?: number | undefined;
  height?: number | undefined;
  data: Record<string, unknown>;
  draggable?: boolean | undefined;
  selected?: boolean | undefined;
  zIndex?: number | undefined;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null | undefined;
  targetHandle?: string | null | undefined;
  type?: string | undefined;
  data?: Record<string, unknown> | undefined;
  selected?: boolean | undefined;
}

/** Same shape as XY Flow's NodePositionChange. */
export interface NodePositionChange {
  id: string;
  type: "position";
  position: XY;
  dragging: boolean;
}

/** Same shape as XY Flow's NodeDimensionChange (emitted when a resize ends). */
export interface NodeDimensionChange {
  id: string;
  type: "dimensions";
  dimensions: { width: number; height: number };
  resizing: boolean;
  setAttributes: true;
}

/** Same shape as XY Flow's NodeSelectionChange / EdgeSelectionChange. */
export interface SelectionChange {
  id: string;
  type: "select";
  selected: boolean;
}

export type NodeChange = NodePositionChange | NodeDimensionChange | SelectionChange;
export type EdgeChange = SelectionChange;

/** Same shape as XY Flow's Connection. */
export interface Connection {
  source: string;
  target: string;
  sourceHandle: string | null;
  targetHandle: string | null;
}

export interface SelectionParams {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export interface FontSpec {
  family: string;
  /** Size in flow units (CSS px at zoom 1). */
  size: number;
  weight?: number | string;
}

export interface RectStyle {
  fill?: RGBA;
  stroke?: RGBA;
  strokeWidth?: number;
  /** Uniform radius or [topLeft, topRight, bottomRight, bottomLeft]. */
  radius?: number | readonly [number, number, number, number];
  /** Dash length in flow units; 0 / undefined draws a solid stroke. */
  dash?: number;
}

export interface ShadowStyle {
  color: RGBA;
  blur: number;
  radius?: number;
  offsetX?: number;
  offsetY?: number;
  spread?: number;
}

export interface TextStyle {
  font: FontSpec;
  color: RGBA;
  /** Truncate with an ellipsis beyond this width. */
  maxWidth?: number;
  /**
   * The solid colour directly behind the text. When given, the text is
   * rasterised over that colour, which lets the browser use the same subpixel
   * (LCD) anti-aliasing it applies to HTML text. Only pass it when the whole
   * line box sits inside an opaque area of exactly this colour.
   */
  background?: RGBA;
  align?: "left" | "center" | "right";
}

export interface IconDef {
  id: string;
  /** Size of the square viewBox the paths are authored in. */
  viewBox: number;
  /** SVG path data, stroked (not filled). */
  paths: readonly string[];
  strokeWidth: number;
}

/**
 * Drawing surface handed to node and edge renderers. Coordinates are in flow
 * units relative to the node's top-left corner (or absolute for edges).
 * Everything is recorded into a display list that the GPU batch replays, so
 * `draw` only runs when the node's data or state changes — not per frame.
 */
export interface Painter {
  rect(x: number, y: number, w: number, h: number, style: RectStyle): void;
  shadow(x: number, y: number, w: number, h: number, style: ShadowStyle): void;
  /** `yCenter` is the vertical centre of the line box, as in CSS. Returns the drawn width. */
  text(str: string, x: number, yCenter: number, style: TextStyle): number;
  icon(icon: IconDef, x: number, y: number, size: number, color: RGBA): void;
  measureText(str: string, font: FontSpec): number;
}

export interface NodeDrawState {
  selected: boolean;
  dragging: boolean;
}

export interface HandlePosition extends XY {
  side: Side;
}

/** A connectable handle, the data counterpart of XY Flow's `<Handle>`. */
export interface HandleDef {
  id: string;
  type: "source" | "target";
  /** Centre of the handle, relative to the node's top-left corner. */
  x: number;
  y: number;
  side: Side;
}

/** Returned by `NodeRenderer.resize` to make a selected node resizable (XY Flow's `<NodeResizer>`). */
export interface ResizeSpec {
  minWidth: number;
  minHeight: number;
  /** Outline and handle border colour. */
  color: RGBA;
  /** Handle fill colour. */
  handleFill: RGBA;
}

/**
 * The GPU counterpart of an XY Flow custom node component: instead of a React
 * component it supplies size, a draw routine and handle positions as data.
 */
export interface NodeRenderer<N extends FlowNode = FlowNode> {
  measure(node: N): { width: number; height: number };
  draw(node: N, painter: Painter, state: NodeDrawState): void;
  /**
   * Colour of the flat chip drawn instead of `draw` when the node is only a
   * few pixels big. Omit to always replay the full display list.
   */
  lodColor?(node: N, state: NodeDrawState): RGBA;
  /** Anchor an edge attaches to, relative to the node's top-left corner. */
  handle?(node: N, handleId: string | null | undefined, kind: "source" | "target"): HandlePosition | null;
  /** Handles a connection can be dragged from / dropped on. */
  connectionHandles?(node: N): readonly HandleDef[];
  /** Rotation about the node's centre, in degrees. */
  rotation?(node: N): number;
  /**
   * Anything the drawing depends on besides the node itself (external
   * highlight state, for example). The cached display list is rebuilt when
   * this value changes.
   */
  version?(node: N): string | number;
  /** Return a spec to let the user resize the node while it is selected. */
  resize?(node: N, state: NodeDrawState): ResizeSpec | null;
  /** Names the part of the node at a point (node-local coordinates), for hover UI. */
  hitRegion?(node: N, x: number, y: number): string | null;
}

export interface EdgeGeometry {
  /** Flattened polyline in flow units: [x0, y0, x1, y1, ...]. */
  points: Float32Array;
  length: number;
  labelX: number;
  labelY: number;
  pointAt(distance: number): XY;
}

export interface EdgeStyle {
  color: RGBA;
  width: number;
  /**
   * Optional dashes drawn over the line and moved along it every frame, like
   * an SVG stroke with an animated `stroke-dashoffset`. Lengths in flow units,
   * `speed` in flow units per second (positive runs source to target).
   */
  dash?: { color: RGBA; width: number; length: number; gap: number; speed: number };
}

export interface EdgeDrawState {
  selected: boolean;
}

/** A draggable control point on an edge (flow coordinates). */
export interface EdgeControl {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export interface EdgeRenderer<E extends FlowEdge = FlowEdge> {
  style(edge: E, state: EdgeDrawState): EdgeStyle;
  /** Corner radius of the smooth-step path. */
  borderRadius?: number;
  /** Optional user-set bend position, mirroring XY Flow's centerX / centerY. */
  center?(edge: E): { x?: number | undefined; y?: number | undefined };
  /** Decorations such as cardinality badges, drawn above nodes. */
  decorate?(edge: E, geometry: EdgeGeometry, painter: Painter, state: EdgeDrawState): void;
  /** Draggable control points; drags are reported through `onEdgeControlDrag`. */
  controls?(edge: E, geometry: EdgeGeometry, state: EdgeDrawState): readonly EdgeControl[];
}

export type NodeRenderers = Record<string, NodeRenderer<never>>;
export type EdgeRenderers = Record<string, EdgeRenderer<never>>;

export interface NodeHoverInfo {
  /** Pointer position relative to the node's top-left corner, in flow units. */
  x: number;
  y: number;
  /** Result of the node renderer's `hitRegion`, if it has one. */
  region: string | null;
}

export interface EdgeControlDrag {
  edge: FlowEdge;
  controlId: string;
  phase: "start" | "move" | "end";
  /** Label (centre) point of the edge path when the drag started. */
  labelX: number;
  labelY: number;
  /** Pointer travel since the drag started, in flow units. */
  dx: number;
  dy: number;
}

export interface FitViewOptions {
  nodes?: readonly { id: string }[];
  padding?: number;
  maxZoom?: number;
  minZoom?: number;
  duration?: number;
}

export interface FrameStats {
  frameMs: number;
  instances: number;
  visibleNodes: number;
  visibleEdges: number;
  totalNodes: number;
  totalEdges: number;
}

export interface ImageExportOptions {
  /** Empty space around the diagram, in flow units. Default 40. */
  padding?: number;
  /** CSS colour painted behind the diagram. Default transparent. */
  backgroundColor?: string;
  /** Output pixels per flow unit. Default 1; reduced automatically for very large diagrams. */
  scale?: number;
}

/** Imperative handle; method names follow XY Flow's `ReactFlowInstance` where one exists. */
export interface FlowInstance {
  getNodes(): FlowNode[];
  getNode(id: string): FlowNode | undefined;
  getEdges(): FlowEdge[];
  getEdge(id: string): FlowEdge | undefined;
  getViewport(): Viewport;
  getZoom(): number;
  setViewport(viewport: Viewport, options?: { duration?: number }): void;
  fitView(options?: FitViewOptions): void;
  zoomIn(options?: { duration?: number }): void;
  zoomOut(options?: { duration?: number }): void;
  zoomTo(zoom: number, options?: { duration?: number }): void;
  screenToFlowPosition(point: XY): XY;
  flowToScreenPosition(point: XY): XY;
  /** Replaces the current selection. */
  setSelection(selection: { nodes?: readonly string[]; edges?: readonly string[] }): void;
  getSelection(): { nodes: string[]; edges: string[] };
  /**
   * Shows nodes at other positions without changing the data, until the next
   * `nodes` update. Lets a host move related nodes along during a drag.
   */
  setNodePositionOverrides(positions: ReadonlyMap<string, XY> | null): void;
  /** Renders the whole diagram to a PNG data URL. */
  toPng(options?: ImageExportOptions): string;
  /** Renders the whole diagram to an SVG document string. */
  toSvg(options?: ImageExportOptions): string;
  /** Draws a frame; call after changing something a renderer's `version` reads. */
  redraw(): void;
  getStats(): FrameStats;
}
