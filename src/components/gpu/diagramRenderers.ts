/**
 * ThothBlueprint's node and edge types for the experimental GPU renderer.
 *
 * These are the GPU counterparts of TableNode / NoteNode / ZoneNode /
 * CustomEdge. The geometry constants were measured from the DOM those
 * components produce inside React Flow, so both renderers lay out the same.
 */
import {
  parseColor,
  withAlpha,
  wrapText,
  type EdgeRenderer,
  type EdgeRenderers,
  type FontSpec,
  type HandleDef,
  type IconDef,
  type NodeRenderer,
  type NodeRenderers,
  type ResizeSpec,
  type RGBA,
} from "thoth-flow";
import { colors, DbRelationship, DbRelationShipLabel } from "@/lib/constants";
import { displayFieldType, fieldDepths, isContainerField, visibleFieldIndices } from "@/lib/mongo/fields";
import { type AppNode, type AppNoteNode, type AppZoneNode, type Column, type ProcessedEdge } from "@/lib/types";

const TABLE_WIDTH = 288;
/** React Flow's `.react-flow__node-default` padding, which the table card inherits. */
const CARD_PADDING = 10;
const CARD_RADIUS = 3;
const BAR_HEIGHT = 6;
const HEADER_GAP = 6;
const TITLE_PADDING = 8;
const TITLE_LINE = 17.5;
const BADGE_HEIGHT = 16;
const ROW_HEIGHT = 28;
const ROW_PADDING_X = 16;
const HANDLE_SIZE = 10;
/** Indent per nesting level of a MongoDB sub-field. */
const NEST_INDENT = 14;
/** Width of the collapse chevron in front of an Object / Array-of-Object field. */
const CHEVRON_SIZE = 12;
const CHEVRON_GAP = 4;
/** The hover "more" button in the table header (a 24px ghost icon button). */
export const TABLE_MENU_BUTTON = 24;

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';

const KEY_ICON: IconDef = {
  id: "lucide-key",
  viewBox: 24,
  strokeWidth: 2,
  paths: [
    "m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4",
    "m21 2-9.6 9.6",
    "M13 15.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z",
  ],
};

const CHEVRON_DOWN: IconDef = { id: "lucide-chevron-down", viewBox: 24, strokeWidth: 2, paths: ["m6 9 6 6 6-6"] };
const LINK_ICON: IconDef = {
  id: "lucide-link",
  viewBox: 24,
  strokeWidth: 2,
  paths: [
    "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71",
    "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
  ],
};
const AMBER: RGBA = parseColor("#f59e0b");
/** MongoDB reference edges: a static dash, so they never read as foreign keys. */
const REFERENCE_DASH: readonly [number, number] = [6, 4];
const CHEVRON_RIGHT: IconDef = { id: "lucide-chevron-right", viewBox: 24, strokeWidth: 2, paths: ["m9 18 6-6-6-6"] };

/** Columns to tint because the selected relationship starts or ends there: table id -> column id. */
export type ColumnHighlights = { current: ReadonlyMap<string, string> };

export interface DiagramTheme {
  dark: boolean;
  sans: string;
  canvas: string;
  dots: string;
  card: RGBA;
  text: RGBA;
  muted: RGBA;
  border: RGBA;
  primary: RGBA;
  foreground: RGBA;
  /** Opaque row tint for the columns of the selected relationship. */
  rowHighlight: RGBA;
}

/** Resolves the colours React Flow and Tailwind would apply for the current theme. */
export function readDiagramTheme(): DiagramTheme {
  const root = getComputedStyle(document.documentElement);
  const dark = document.documentElement.classList.contains("dark");
  const variable = (name: string, fallback: RGBA) => parseColor(root.getPropertyValue(name), fallback);
  const foreground = variable("--foreground", dark ? [0.97, 0.97, 0.97, 1] : [0.2, 0.2, 0.2, 1]);
  const card = dark ? parseColor("#1e1e1e") : parseColor("#ffffff");
  // Tailwind bg-blue-50 in light mode, bg-blue-900/20 over the card in dark mode.
  const blue900 = parseColor("#1e3a8a");
  const rowHighlight: RGBA = dark
    ? [card[0] + (blue900[0] - card[0]) * 0.2, card[1] + (blue900[1] - card[1]) * 0.2, card[2] + (blue900[2] - card[2]) * 0.2, 1]
    : parseColor("#eff6ff");
  return {
    rowHighlight,
    dark,
    sans: getComputedStyle(document.body).fontFamily || "ui-sans-serif, system-ui, sans-serif",
    // React Flow's own node/background defaults per colour mode.
    canvas: dark ? "#141414" : "transparent",
    dots: dark ? "#777777" : "#91919a",
    card,
    text: dark ? parseColor("#f8f8f8") : foreground,
    muted: variable("--muted-foreground", [0.5, 0.5, 0.5, 1]),
    border: variable("--border", [0.5, 0.5, 0.5, 1]),
    primary: variable("--primary", foreground),
    foreground,
  };
}

/** Chrome snaps CSS borders down to whole device pixels; layout must follow suit. */
function hairline(): number {
  const dpr = window.devicePixelRatio || 1;
  return Math.max(1, Math.floor(dpr)) / dpr;
}

const BLACK_10: RGBA = [0, 0, 0, 0.1];
const YELLOW: RGBA = parseColor("#eab308");
const BLUE: RGBA = parseColor("#3b82f6");
const WHITE: RGBA = [1, 1, 1, 1];
const RESIZE_BLUE: RGBA = parseColor("#60a5fa");
const HANDLE_SUFFIX = /-(left|right)-(source|target)$/;

export interface TableLayout {
  border: number;
  inset: number;
  titleLines: string[];
  titleTop: number;
  badgeTop: number | null;
  pkCount: number;
  /** Top of each column's row, by column index. A folded sub-field gets its visible ancestor's row. */
  rowTops: number[];
  /** Vertical centre of each column's row, by column index (same rule as `rowTops`). */
  rowCenters: number[];
  /** Indices of the columns that are drawn, in order. */
  visible: number[];
  /** Nesting depth by column index (0 for every SQL column). */
  depths: number[];
  /** Bottom of the header (start of the column rows). */
  contentTop: number;
  height: number;
  columnIndex: Map<string, number>;
  handles: HandleDef[];
}

function createTableRenderer(
  theme: DiagramTheme,
  highlights: ColumnHighlights,
): { renderer: NodeRenderer<AppNode>; layoutOf: (node: AppNode) => TableLayout } {
  const titleFont: FontSpec = { family: theme.sans, size: 14, weight: 600 };
  const rowFont: FontSpec = { family: theme.sans, size: 12 };
  const monoFont: FontSpec = { family: MONO, size: 12 };
  const badgeFont: FontSpec = { family: theme.sans, size: 10 };
  const layouts = new WeakMap<object, TableLayout>();

  const layoutOf = (node: AppNode): TableLayout => {
    const cached = layouts.get(node.data);
    if (cached) return cached;
    const border = hairline();
    const inset = border + CARD_PADDING;
    const columns: Column[] = node.data.columns ?? [];
    const titleLines = wrapText(node.data.label ?? "", titleFont, TABLE_WIDTH - inset * 2 - TITLE_PADDING * 2, 2);
    let y = inset + BAR_HEIGHT + HEADER_GAP;
    const titleTop = y;
    y += TITLE_PADDING * 2 + Math.max(1, titleLines.length) * TITLE_LINE;
    const pkCount = columns.reduce((n, c) => n + (c.pk ? 1 : 0), 0);
    let badgeTop: number | null = null;
    if (pkCount >= 2) {
      y += HEADER_GAP;
      badgeTop = y;
      y += BADGE_HEIGHT + 4;
    }
    const contentTop = y;
    const rowTops: number[] = new Array<number>(columns.length).fill(y);
    const rowCenters: number[] = new Array<number>(columns.length).fill(y + ROW_HEIGHT / 2);
    const columnIndex = new Map<string, number>();
    columns.forEach((column, i) => columnIndex.set(column.id, i));
    const nested = columns.some((c) => c.parentId);
    const depthById = nested ? fieldDepths(columns) : null;
    const depths = columns.map((c) => depthById?.get(c.id) ?? 0);
    const visible = nested ? visibleFieldIndices(columns) : columns.map((_, i) => i);
    const handles: HandleDef[] = [];
    visible.forEach((i, v) => {
      const column = columns[i];
      if (!column) return;
      rowTops[i] = y;
      // Same four handles per column as TableNode; the source ones are listed
      // last because they sit on top there and are what a drag starts from.
      const cy = y + (v > 0 ? border : 0) + ROW_HEIGHT / 2;
      rowCenters[i] = cy;
      const leftX = inset + HANDLE_SIZE / 2;
      const rightX = TABLE_WIDTH - inset - HANDLE_SIZE / 2;
      handles.push(
        { id: `${column.id}-left-target`, type: "target", x: leftX, y: cy, side: "left" },
        { id: `${column.id}-right-target`, type: "target", x: rightX, y: cy, side: "right" },
        { id: `${column.id}-left-source`, type: "source", x: leftX, y: cy, side: "left" },
        { id: `${column.id}-right-source`, type: "source", x: rightX, y: cy, side: "right" },
      );
      y += ROW_HEIGHT + (v > 0 ? border : 0);
    });
    if (visible.length < columns.length) {
      // A folded sub-field anchors (edges, tooltips) to its nearest visible ancestor's row.
      const shown = new Set(visible);
      columns.forEach((column, i) => {
        if (shown.has(i)) return;
        let parentId = column.parentId;
        for (let guard = 0; parentId && guard < columns.length; guard++) {
          const p = columnIndex.get(parentId);
          if (p === undefined) break;
          if (shown.has(p)) {
            rowTops[i] = rowTops[p] ?? contentTop;
            rowCenters[i] = rowCenters[p] ?? contentTop + ROW_HEIGHT / 2;
            break;
          }
          parentId = columns[p]?.parentId;
        }
      });
    }
    const layout = {
      border, inset, titleLines, titleTop, badgeTop, pkCount, rowTops, rowCenters, visible, depths,
      contentTop, height: y + inset, columnIndex, handles,
    };
    layouts.set(node.data, layout);
    return layout;
  };

  /** Vertical centre of a row's content box (the divider sits above it). */
  const rowCenter = (layout: TableLayout, i: number) => layout.rowCenters[i] ?? 0;
  /** Left edge of a row's content: indented by nesting depth. */
  const rowContentLeft = (layout: TableLayout, i: number) => layout.inset + ROW_PADDING_X + (layout.depths[i] ?? 0) * NEST_INDENT;

  const renderer: NodeRenderer<AppNode> = {
    measure(node) {
      return { width: TABLE_WIDTH, height: layoutOf(node).height };
    },

    // Redraw when the highlighted column of this table changes.
    version: (node) => highlights.current.get(node.id) ?? "",

    connectionHandles: (node) => (node.data.renderHints?.hideHandles ? [] : layoutOf(node).handles),

    hitRegion(node, x, y) {
      const layout = layoutOf(node);
      if (y < layout.contentTop) return "header";
      const columns: Column[] = node.data.columns ?? [];
      for (let v = layout.visible.length - 1; v >= 0; v--) {
        const i = layout.visible[v] ?? 0;
        const column = columns[i];
        if (!column || y < (layout.rowTops[i] ?? Infinity)) continue;
        if (isContainerField(column)) {
          const left = rowContentLeft(layout, i);
          if (x >= left - 4 && x <= left + CHEVRON_SIZE + CHEVRON_GAP) return `chevron:${column.id}`;
        }
        return `column:${column.id}`;
      }
      return x >= 0 ? "body" : null;
    },

    draw(node, p, state) {
      const layout = layoutOf(node);
      const { border, inset, height } = layout;
      const color = parseColor(node.data.color, parseColor(colors.DEFAULT_TABLE_COLOR));
      const innerWidth = TABLE_WIDTH - inset * 2;
      const columns: Column[] = node.data.columns ?? [];

      if (state.selected) {
        p.shadow(0, 0, TABLE_WIDTH, height, { color: withAlpha(color, 0.25), blur: 8, radius: CARD_RADIUS });
      } else {
        // Tailwind's shadow-md.
        p.shadow(0, 0, TABLE_WIDTH, height, { color: BLACK_10, blur: 6, spread: -1, offsetY: 4, radius: CARD_RADIUS });
        p.shadow(0, 0, TABLE_WIDTH, height, { color: BLACK_10, blur: 4, spread: -2, offsetY: 2, radius: CARD_RADIUS });
      }
      p.rect(0, 0, TABLE_WIDTH, height, {
        fill: theme.card,
        stroke: state.selected ? color : theme.border,
        strokeWidth: border,
        radius: CARD_RADIUS,
      });
      p.rect(inset, inset, innerWidth, BAR_HEIGHT, { fill: color, radius: [7, 7, 0, 0] });

      layout.titleLines.forEach((line, i) => {
        p.text(line, TABLE_WIDTH / 2, layout.titleTop + TITLE_PADDING + TITLE_LINE * (i + 0.5), {
          font: titleFont,
          color: theme.text,
          align: "center",
          background: theme.card,
        });
      });

      if (layout.badgeTop !== null) {
        const label = `Composite PK (${layout.pkCount})`;
        const width = border * 2 + 12 + 10 + 2 + p.measureText(label, badgeFont);
        const x = (TABLE_WIDTH - width) / 2;
        p.rect(x, layout.badgeTop, width, BADGE_HEIGHT, {
          stroke: withAlpha(YELLOW, 0.4),
          strokeWidth: border,
          radius: BADGE_HEIGHT / 2,
        });
        p.icon(KEY_ICON, x + border + 6, layout.badgeTop + 3, 10, YELLOW);
        p.text(label, x + border + 18, layout.badgeTop + BADGE_HEIGHT / 2, { font: badgeFont, color: YELLOW });
      }

      const right = TABLE_WIDTH - inset - ROW_PADDING_X;
      const highlighted = highlights.current.get(node.id);
      layout.visible.forEach((i, v) => {
        const column = columns[i];
        if (!column) return;
        const rowTop = layout.rowTops[i] ?? 0;
        const tinted = column.id === highlighted;
        const rowFill = tinted ? theme.rowHighlight : theme.card;
        if (tinted) p.rect(inset, rowTop + (v > 0 ? border : 0), innerWidth, ROW_HEIGHT, { fill: rowFill });
        if (v > 0) p.rect(inset, rowTop, innerWidth, border, { fill: theme.border });
        const cy = rowCenter(layout, i);
        let x = rowContentLeft(layout, i);
        if (isContainerField(column)) {
          p.icon(column.isCollapsed ? CHEVRON_RIGHT : CHEVRON_DOWN, x, cy - CHEVRON_SIZE / 2, CHEVRON_SIZE, theme.muted);
          x += CHEVRON_SIZE + CHEVRON_GAP;
        }
        if (column.pk) {
          p.icon(KEY_ICON, x, cy - 6, 12, YELLOW);
          x += 16;
        }
        // MongoDB reference: "ObjectId → users", or a warning when the target is gone.
        const refTarget = column.ref ? node.data.renderHints?.references?.[column.id] : undefined;
        if (refTarget !== undefined) {
          p.icon(LINK_ICON, x, cy - 6, 12, refTarget === null ? AMBER : theme.muted);
          x += 16;
        }
        const typeLabel =
          refTarget === undefined
            ? displayFieldType(column)
            : refTarget === null
              ? `${displayFieldType(column)} → missing`
              : `${displayFieldType(column)} → ${refTarget}`;
        const typeWidth = p.text(typeLabel, right, cy, {
          font: monoFont,
          color: refTarget === null ? AMBER : theme.muted,
          align: "right",
          background: rowFill,
          maxWidth: (right - x) * 0.62,
        });
        const mark = column.nullable ? p.measureText("?", monoFont) + 4 : 0;
        const nameWidth = p.text(column.name ?? "", x, cy, {
          font: rowFont,
          color: theme.text,
          maxWidth: right - typeWidth - x - mark,
          background: rowFill,
        });
        // No background here: its cell would paint over the last pixels of the name.
        if (column.nullable) p.text("?", x + nameWidth, cy, { font: monoFont, color: theme.muted });
      });

      if (state.selected && !node.data.renderHints?.hideHandles) {
        layout.visible.forEach((i) => {
          const y = rowCenter(layout, i) - HANDLE_SIZE / 2;
          const style = { fill: color, stroke: theme.card, strokeWidth: border, radius: HANDLE_SIZE / 2 };
          p.rect(inset, y, HANDLE_SIZE, HANDLE_SIZE, style);
          p.rect(TABLE_WIDTH - inset - HANDLE_SIZE, y, HANDLE_SIZE, HANDLE_SIZE, style);
        });
      }
    },

    lodColor(node, state) {
      const color = parseColor(node.data.color, parseColor(colors.DEFAULT_TABLE_COLOR));
      return state.selected ? color : withAlpha(color, 0.7);
    },

    handle(node, handleId) {
      const match = handleId ? HANDLE_SUFFIX.exec(handleId) : null;
      if (!handleId || !match) return null;
      const layout = layoutOf(node);
      const index = layout.columnIndex.get(handleId.slice(0, match.index));
      if (index === undefined) return null;
      const side = match[1] === "left" ? "left" : "right";
      return { x: side === "left" ? layout.inset : TABLE_WIDTH - layout.inset, y: rowCenter(layout, index), side };
    },
  };

  return { renderer, layoutOf };
}

function createNoteRenderer(theme: DiagramTheme): NodeRenderer<AppNoteNode> {
  const font: FontSpec = { family: theme.sans, size: 14 };
  const fill = parseColor("#fef08a");
  const ink = parseColor("#713f12");
  const resize: ResizeSpec = { minWidth: 120, minHeight: 120, color: RESIZE_BLUE, handleFill: WHITE };
  return {
    measure: (node) => ({ width: node.width ?? 192, height: node.height ?? 192 }),
    // NoteNode is tilted with `rotate(-2deg)`.
    rotation: () => -2,
    resize: (node) => (node.data.isPositionLocked ? null : resize),
    draw(node, p, state) {
      const width = node.width ?? 192;
      const height = node.height ?? 192;
      p.shadow(0, 0, width, height, { color: BLACK_10, blur: 6, spread: -1, offsetY: 4, radius: 6 });
      p.shadow(0, 0, width, height, { color: BLACK_10, blur: 4, spread: -2, offsetY: 2, radius: 6 });
      p.rect(0, 0, width, height, state.selected ? { fill, stroke: BLUE, strokeWidth: 2, radius: 6 } : { fill, radius: 6 });
      const pad = 14;
      const maxLines = Math.max(1, Math.floor((height - pad * 2) / 20));
      wrapText(node.data.text ?? "", font, width - pad * 2, maxLines).forEach((line, i) => {
        p.text(line, pad, pad + 20 * (i + 0.5), { font, color: ink, background: fill });
      });
    },
  };
}

function createZoneRenderer(theme: DiagramTheme): NodeRenderer<AppZoneNode> {
  const font: FontSpec = { family: theme.sans, size: 16, weight: 600 };
  const resize: ResizeSpec = { minWidth: 150, minHeight: 150, color: RESIZE_BLUE, handleFill: WHITE };
  return {
    measure: (node) => ({ width: node.width ?? 300, height: node.height ?? 300 }),
    resize: (node) => (node.data.isLocked ? null : resize),
    draw(node, p, state) {
      const width = node.width ?? 300;
      const height = node.height ?? 300;
      const custom = node.data.color ? parseColor(node.data.color, theme.primary) : null;
      const locked = Boolean(node.data.isLocked);
      const stroke = state.selected
        ? BLUE
        : custom
          ? ([custom[0], custom[1], custom[2], 0.5] as RGBA)
          : withAlpha(theme.primary, locked ? 0.4 : 0.2);
      p.rect(0, 0, width, height, {
        fill: custom ?? withAlpha(theme.primary, 0.05),
        stroke,
        strokeWidth: 2,
        radius: 8,
        dash: locked ? 0 : 5,
      });
      p.text(node.data.name || "Zone", width / 2, 2 + 4 + 12, {
        font,
        color: withAlpha(theme.foreground, 0.8),
        align: "center",
        maxWidth: width - 4 - 8 - 48,
      });
    },
  };
}

function createEdgeRenderer(theme: DiagramTheme): EdgeRenderer<ProcessedEdge> {
  const highlight = parseColor(colors.HIGHLIGHT);
  const stroke = parseColor(colors.DEFAULT_STROKE);
  const indicator = parseColor(colors.DEFAULT_INDICATOR);
  const font: FontSpec = { family: theme.sans, size: 10, weight: 700 };

  const labels = (relationship: string | undefined): [string, string] => {
    const { ONE, MANY } = DbRelationShipLabel;
    switch (relationship) {
      case DbRelationship.ONE_TO_ONE:
        return [ONE, ONE];
      case DbRelationship.MANY_TO_ONE:
        return [MANY, ONE];
      case DbRelationship.MANY_TO_MANY:
        return [MANY, MANY];
      default:
        return [ONE, MANY];
    }
  };

  return {
    borderRadius: 10,
    style: (edge, state) => {
      const reference = edge.data?.["kind"] === "reference";
      if (edge.data?.isHighlighted || state.selected) {
        // Same marching white dashes as CustomEdge: "10, 20" moving 30 units every 2s.
        const marching = { color: WHITE, width: 2, length: 10, gap: 20, speed: 15 };
        return reference
          ? { color: highlight, width: 2, strokeDasharray: REFERENCE_DASH }
          : { color: highlight, width: 2, dash: marching };
      }
      return reference ? { color: stroke, width: 1.5, strokeDasharray: REFERENCE_DASH } : { color: stroke, width: 1.5 };
    },
    center: (edge) => ({ x: edge.data?.centerX, y: edge.data?.centerY }),
    decorate(edge, geometry, p, state) {
      const active = Boolean(edge.data?.isHighlighted) || state.selected;
      const distance = Math.min(40, geometry.length / 2 - 5);
      const [sourceLabel, targetLabel] = labels(edge.data?.relationship);
      const badge = (at: number, label: string) => {
        const { x, y } = geometry.pointAt(at);
        p.rect(x - 9, y - 9, 18, 18, { fill: active ? highlight : indicator, radius: 9 });
        p.text(label, x, y - 0.5, { font, color: WHITE, align: "center" });
      };
      badge(distance, sourceLabel);
      badge(geometry.length - distance, targetLabel);
      // Drag handles of a selected relationship, as CustomEdge's EdgeHandle.
      if (state.selected) {
        for (const control of controlPoints(geometry)) {
          p.rect(control.x - 6, control.y - 6, 12, 12, { fill: highlight, stroke: WHITE, strokeWidth: 2, radius: 6 });
        }
      }
    },
    controls: (_edge, geometry, state) => (state.selected ? controlPoints(geometry) : []),
  };
}

/** The label point plus the quarter points of the path, where CustomEdge puts its handles. */
function controlPoints(geometry: { length: number; labelX: number; labelY: number; pointAt(distance: number): { x: number; y: number } }) {
  const points = [{ id: "center", x: geometry.labelX, y: geometry.labelY, radius: 6 }];
  if (geometry.length > 0) {
    points.push({ id: "quarter", ...geometry.pointAt(geometry.length * 0.25), radius: 6 });
    points.push({ id: "three-quarter", ...geometry.pointAt(geometry.length * 0.75), radius: 6 });
  }
  return points;
}

export function createDiagramRenderers(
  theme: DiagramTheme,
  highlights: ColumnHighlights,
): { nodeTypes: NodeRenderers; edgeTypes: EdgeRenderers; tableLayout: (node: AppNode) => TableLayout } {
  const edge = createEdgeRenderer(theme);
  const table = createTableRenderer(theme, highlights);
  return {
    tableLayout: table.layoutOf,
    nodeTypes: {
      table: table.renderer,
      note: createNoteRenderer(theme),
      zone: createZoneRenderer(theme),
    },
    edgeTypes: { default: edge, custom: edge },
  };
}
