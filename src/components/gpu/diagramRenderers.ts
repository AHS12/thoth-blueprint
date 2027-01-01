/**
 * ThothBlueprint's node and edge types for the experimental GPU renderer.
 *
 * These are the GPU counterparts of TableNode / NoteNode / ZoneNode /
 * CustomEdge. The geometry constants were measured from the DOM those
 * components produce inside React Flow, so both renderers lay out the same.
 */
import {
  parseColor,
  strokeRenderer,
  withAlpha,
  wrapText,
  type BackgroundOptions,
  type EdgeGeometry,
  type EdgeRenderer,
  type EdgeRenderers,
  type FontSpec,
  type HandleDef,
  type IconDef,
  type NodeRenderer,
  type NodeRenderers,
  type Rect,
  type ResizeSpec,
  type RGBA,
  type StrokeNode,
} from "thoth-flow";
import { i18n } from "@/i18n";
import { type TFunction } from "i18next";
import { colors, DbRelationship, DbRelationShipLabel } from "@/lib/constants";
import { addDotsAlong, addDotsBetween, routeThrough, usableBends, type BendEdit, type LineEnds } from "@/lib/edgeBends";
import { displayFieldType, fieldDepths, isContainerField, visibleFieldIndices } from "@/lib/document/fields";
import { type AppDrawingNode, type AppNode, type AppNoteNode, type AppZoneNode, type CanvasBackground, type Column, type ProcessedEdge } from "@/lib/types";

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

/** What edge labels are placed against, so they keep off tables and off each other. */
export interface EdgeLabelScene {
  /** Whether a rectangle (flow units) overlaps a table or note; the canvas wires it to Thoth Flow. */
  overlapsNode: (rect: Rect) => boolean;
  /** Label boxes placed since the edges last changed, by edge id. */
  placed: Map<string, Rect>;
}

export interface DiagramTheme {
  dark: boolean;
  sans: string;
  canvas: string;
  dots: string;
  /** Fine grid lines and crosses. */
  gridLine: string;
  /** The coarse lines of the "grid" background. */
  gridLineMajor: string;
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
    gridLine: dark ? "#262626" : "#ececef",
    gridLineMajor: dark ? "#333333" : "#dcdce1",
    card,
    text: dark ? parseColor("#f8f8f8") : foreground,
    muted: variable("--muted-foreground", [0.5, 0.5, 0.5, 1]),
    border: variable("--border", [0.5, 0.5, 0.5, 1]),
    primary: variable("--primary", foreground),
    foreground,
  };
}

/** Spacing of the canvas pattern and of snap-to-grid, in flow units, so snapped tables sit on the lines. */
export const GRID_GAP = 20;

/** Thoth Flow's background option for the chosen canvas pattern. */
export function canvasBackgroundPattern(kind: CanvasBackground, theme: DiagramTheme): BackgroundOptions | BackgroundOptions[] | null {
  switch (kind) {
    case "none":
      return null;
    case "lines":
      return { variant: "lines", gap: GRID_GAP, color: theme.gridLine };
    case "grid":
      return [
        { variant: "lines", gap: GRID_GAP, color: theme.gridLine },
        { variant: "lines", gap: GRID_GAP * 5, color: theme.gridLineMajor },
      ];
    case "cross":
      return { variant: "cross", gap: GRID_GAP * 2, size: 6, color: theme.dots };
    default:
      return { variant: "dots", gap: GRID_GAP, size: 1, color: theme.dots };
  }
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

export interface TableBadge {
  label: string;
  color: RGBA;
  key?: boolean;
}

const GREEN: RGBA = parseColor("#16a34a");

/** What a card says about itself under its title. */
function tableBadges(node: AppNode, pkCount: number, t: TFunction<["editor", "common"]>): TableBadge[] {
  const badges: TableBadge[] = [];
  if (pkCount >= 2) badges.push({ label: t("editor:canvas.badges.compositePk", { columns: pkCount }), color: YELLOW, key: true });
  if (node.data.isExternal) badges.push({ label: t("editor:canvas.badges.readOnly"), color: GREEN });
  if (node.data.rlsEnabled) {
    const policies = node.data.policies?.length ?? 0;
    badges.push({ label: policies ? t("editor:canvas.badges.rlsPolicies", { count: policies }) : t("editor:canvas.badges.rlsNoPolicies"), color: GREEN });
  } else if (node.data.policies?.length) {
    badges.push({ label: t("editor:canvas.badges.policiesRlsOff"), color: YELLOW });
  }
  const pbType = node.data.pocketbase?.type;
  if (pbType === "auth" || pbType === "view") badges.push({ label: pbType === "auth" ? t("editor:canvas.badges.auth") : t("editor:canvas.badges.view"), color: BLUE });
  return badges;
}

export interface TableLayout {
  border: number;
  inset: number;
  titleLines: string[];
  titleTop: number;
  badgeTop: number | null;
  pkCount: number;
  /** Chips under the title: composite key, row level security, PocketBase collection type. */
  badges: TableBadge[];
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
  t: TFunction<["editor", "common"]>,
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
    const titleLines = wrapText(node.data.renderHints?.title ?? node.data.label ?? "", titleFont, TABLE_WIDTH - inset * 2 - TITLE_PADDING * 2, 2);
    let y = inset + BAR_HEIGHT + HEADER_GAP;
    const titleTop = y;
    y += TITLE_PADDING * 2 + Math.max(1, titleLines.length) * TITLE_LINE;
    const pkCount = columns.reduce((n, c) => n + (c.pk ? 1 : 0), 0);
    let badgeTop: number | null = null;
    const badges = tableBadges(node, pkCount, t);
    if (badges.length > 0) {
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
      border, inset, titleLines, titleTop, badgeTop, pkCount, badges, rowTops, rowCenters, visible, depths,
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
        const top = layout.badgeTop;
        const gap = 6;
        const widths = layout.badges.map((b) => border * 2 + 12 + (b.key ? 12 : 0) + p.measureText(b.label, badgeFont));
        let x = (TABLE_WIDTH - widths.reduce((sum, w) => sum + w, 0) - gap * (widths.length - 1)) / 2;
        layout.badges.forEach((badge, i) => {
          const width = widths[i] ?? 0;
          p.rect(x, top, width, BADGE_HEIGHT, { stroke: withAlpha(badge.color, 0.4), strokeWidth: border, radius: BADGE_HEIGHT / 2 });
          let textX = x + border + 6;
          if (badge.key) {
            p.icon(KEY_ICON, textX, top + 3, 10, badge.color);
            textX += 12;
          }
          p.text(badge.label, textX, top + BADGE_HEIGHT / 2, { font: badgeFont, color: badge.color });
          x += width + gap;
        });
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
      return tableChipColor(node, state.selected);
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

function createZoneRenderer(theme: DiagramTheme, t: TFunction<["editor", "common"]>): NodeRenderer<AppZoneNode> {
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
      p.text(node.data.name || t("editor:canvas.badges.zoneFallback"), width / 2, 2 + 4 + 12, {
        font,
        color: withAlpha(theme.foreground, 0.8),
        align: "center",
        maxWidth: width - 4 - 8 - 48,
      });
    },
  };
}

interface DiagramEdgeRenderers {
  /** Lines the canvas routes by itself. */
  renderer: EdgeRenderer<ProcessedEdge>;
  /** Lines with bends of their own. */
  bent: EdgeRenderer<ProcessedEdge>;
  /** What dragging a dot of a selected line changes, or null for the dot that moves the middle run. */
  editOf: (edge: object, controlId: string) => BendEdit | null;
}

function createEdgeRenderer(theme: DiagramTheme, scene: EdgeLabelScene): DiagramEdgeRenderers {
  const highlight = parseColor(colors.HIGHLIGHT);
  const stroke = parseColor(colors.DEFAULT_STROKE);
  const cardinalityFont: FontSpec = { family: theme.sans, size: 10, weight: 600 };
  const detailFont: FontSpec = { family: MONO, size: 10, weight: 400 };
  // Chips and labels are small cards on the line: the table card's fill, ringed in the line's
  // colour, with the table's text colours. An active edge fills its chips with the highlight.
  const CHIP_WIDTH = 20;
  const CHIP_HEIGHT = 18;
  const CHIP_RADIUS = 4;
  /**
   * Edges attach at the table's handle, a card padding (plus border) inside the card, so this
   * much of each end is hidden under the card. Badge spacing is measured from the card's edge.
   */
  const UNDER_CARD = CARD_PADDING + 1;
  /** Visible line between the table's edge and a badge, as in drawDB. */
  const BADGE_GAP = 12;
  const BORDER_RADIUS = 10;
  /**
   * Straight run out of each handle before the path turns (Thoth Flow's default is 20): long
   * enough that the end badges sit on a straight line, clear of the table and of the first bend.
   */
  const STUB = UNDER_CARD + BADGE_GAP + CHIP_WIDTH + 2 + BORDER_RADIUS;
  /** Spots along the path a label may take, best first, when the middle is covered. */
  const LABEL_SPOTS = [0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88];
  /** Breathing room kept around a label when testing it against tables and other labels. */
  const LABEL_CLEARANCE = 4;

  const intersects = (a: Rect, b: Rect) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  const LABEL_HEIGHT = 20;
  /** Step of the fallback scan along the path when none of the preferred spots is free. */
  const LABEL_SCAN_STEP = 12;

  /** How crowded a label box would be: 2 for covering a table or note, 1 for another label. */
  const crowding = (edgeId: string, centre: { x: number; y: number }, width: number) => {
    const box = {
      x: centre.x - width / 2 - LABEL_CLEARANCE,
      y: centre.y - LABEL_HEIGHT / 2 - LABEL_CLEARANCE,
      width: width + LABEL_CLEARANCE * 2,
      height: LABEL_HEIGHT + LABEL_CLEARANCE * 2,
    };
    if (scene.overlapsNode(box)) return 2;
    for (const [id, other] of scene.placed) if (id !== edgeId && intersects(box, other)) return 1;
    return 0;
  };

  /**
   * Where an edge's label goes, and how wide it is. Tries each width in turn (the full label,
   * then the cardinality alone): first the path's middle and a few preferred spots, then a scan
   * along the whole path. If nothing is free it takes the least crowded spot for the first width.
   */
  const placeLabel = (edgeId: string, geometry: EdgeGeometry, widths: readonly number[]) => {
    const preferred = [
      { x: geometry.labelX, y: geometry.labelY },
      ...LABEL_SPOTS.map((spot) => geometry.pointAt(geometry.length * spot)),
    ];
    const scan = function* () {
      yield* preferred;
      for (let at = LABEL_SCAN_STEP; at < geometry.length - LABEL_SCAN_STEP; at += LABEL_SCAN_STEP) {
        yield geometry.pointAt(at);
      }
    };
    let fallback = { x: geometry.labelX, y: geometry.labelY, width: widths[0] ?? 0 };
    let fallbackScore = Infinity;
    let found: typeof fallback | null = null;
    for (const width of widths) {
      for (const centre of scan()) {
        const score = crowding(edgeId, centre, width);
        if (score === 0) {
          found = { ...centre, width };
          break;
        }
        if (width === widths[0] && score < fallbackScore) {
          fallback = { ...centre, width };
          fallbackScore = score;
        }
      }
      if (found) break;
    }
    const spot = found ?? fallback;
    scene.placed.set(edgeId, { x: spot.x - spot.width / 2, y: spot.y - LABEL_HEIGHT / 2, width: spot.width, height: LABEL_HEIGHT });
    return spot;
  };
  const LABEL_PADDING_X = 8;
  const LABEL_DIVIDER_GAP = 7;
  const LABEL_MAX_WIDTH = 240;

  /** "N" reads as a symbol on the line; the stored label is lower-case "n". */
  const shown = (cardinality: string) => cardinality.toUpperCase();

  const ends = (relationship: string | undefined): [string, string] => {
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

  // What the last look at an edge found out: where its ends are, and what each of its dots does.
  const endsOf = new WeakMap<object, LineEnds>();
  const editsOf = new WeakMap<object, Map<string, BendEdit>>();

  /** The dots of a selected line: filled ones move a part of it, hollow ones add a bend when dragged. */
  const dotsOf = (edge: ProcessedEdge, geometry: EdgeGeometry): LineDot[] => {
    // A subcollection's link isn't stored, so there is nowhere to keep a bend.
    if (edge.data.kind === "subcollection") return [];
    const edits = new Map<string, BendEdit>();
    const dots: LineDot[] = [];
    const bends = usableBends(edge.data.bends);
    const ends = endsOf.get(edge);
    if (bends.length > 0 && ends) {
      bends.forEach((at, index) => {
        const id = `bend:${index}`;
        edits.set(id, { bends, index, ends: [ends.source, ends.target] });
        dots.push({ id, x: at.x, y: at.y, radius: 6 });
      });
    } else {
      dots.push(...controlPoints(geometry));
    }
    const adding = bends.length > 0 && ends ? addDotsBetween(ends, bends, STUB) : addDotsAlong(geometry.points, STUB);
    adding.forEach(({ at, edit }, i) => {
      // On the run that already has its own dot, that one is enough.
      if (dots.some((other) => Math.hypot(other.x - at.x, other.y - at.y) < 24)) return;
      const id = `add:${i}`;
      edits.set(id, edit);
      dots.push({ id, x: at.x, y: at.y, radius: 5, adds: true });
    });
    editsOf.set(edge, edits);
    return dots;
  };

  const renderer: EdgeRenderer<ProcessedEdge> = {
    borderRadius: BORDER_RADIUS,
    offset: STUB,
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
      // A Firestore subcollection's parent link is a plain solid line: no cardinality or label.
      if (edge.data?.kind === "subcollection") return;
      const active = Boolean(edge.data?.isHighlighted) || state.selected;
      const [sourceEnd, targetEnd] = ends(edge.data?.relationship);
      const ring = active ? highlight : stroke;

      const sourceRun = straightRun(geometry.points, false);
      const targetRun = straightRun(geometry.points, true);

      const drawChips = () => {
        // On the stub the path leaves the table by, a visible gap out from the card. A saved bend
        // can turn the path sooner than the stub: then that end's chip is pulled in so it stays
        // on the straight part, though never onto the card.
        const half = CHIP_WIDTH / 2;
        const wanted = UNDER_CARD + BADGE_GAP + half;
        const nearest = UNDER_CARD + 2 + half;
        const along = (run: number) => Math.min(Math.max(Math.min(wanted, run - half - 1), nearest), geometry.length / 2);
        const chip = (at: number, text: string) => {
          const { x, y } = geometry.pointAt(at);
          p.rect(x - half, y - CHIP_HEIGHT / 2, CHIP_WIDTH, CHIP_HEIGHT, {
            fill: active ? highlight : theme.card,
            stroke: ring,
            strokeWidth: 1,
            radius: CHIP_RADIUS,
          });
          p.text(shown(text), x, y, { font: cardinalityFont, color: active ? WHITE : theme.text, align: "center" });
        };
        chip(along(sourceRun), sourceEnd);
        chip(geometry.length - along(targetRun), targetEnd);
      };

      const drawCrowsFeet = () => {
        // ER notation drawn with the line: a crow's foot where many rows meet the table, a
        // double bar where exactly one does. Both start at the card's edge.
        const end = (fromEnd: boolean, cardinality: string) => {
          const at = fromEnd ? geometry.length - UNDER_CARD : UNDER_CARD;
          const edge = geometry.pointAt(Math.min(at, geometry.length));
          const direction = endDirection(geometry.points, fromEnd);
          const icon = crowsFootIcon(cardinality === DbRelationShipLabel.MANY ? "many" : "one", direction);
          const box = CROWS_FOOT_BOX;
          const x = direction === "left" ? edge.x - box : direction === "right" ? edge.x : edge.x - box / 2;
          const y = direction === "up" ? edge.y - box : direction === "down" ? edge.y : edge.y - box / 2;
          p.icon(icon, x, y, box, ring);
        };
        end(false, sourceEnd);
        end(true, targetEnd);
      };

      const drawEnds = () => (edge.data?.endMarkers === "crowsfoot" ? drawCrowsFeet() : drawChips());

      // With labels on, the midpoint label carries the cardinality and replaces the end markers.
      // A selected edge keeps the markers: its bend handle sits where the label would be.
      const label = edge.data?.edgeLabel;
      if (!label || state.selected) {
        drawEnds();
      } else {
        const cardinality = `${shown(sourceEnd)} : ${shown(targetEnd)}`;
        const cardinalityWidth = p.measureText(cardinality, cardinalityFont);
        const detail = label.detail;
        const detailWidth = detail ? p.measureText(detail, detailFont) : 0;
        const full = LABEL_PADDING_X * 2 + cardinalityWidth + (detail ? LABEL_DIVIDER_GAP * 2 + 1 + detailWidth : 0);
        const compact = LABEL_PADDING_X * 2 + cardinalityWidth;
        // On a short edge the detail is dropped first; the cardinality always shows.
        const fits = Boolean(detail) && Math.min(full, LABEL_MAX_WIDTH) <= geometry.length - 2 * HANDLE_SIZE;
        // Where the full label finds no free spot, the cardinality alone may.
        const centre = placeLabel(edge.id, geometry, fits ? [Math.min(full, LABEL_MAX_WIDTH), compact] : [compact]);
        const width = centre.width;
        const showDetail = fits && width !== compact;
        const left = centre.x - width / 2;
        const top = centre.y - LABEL_HEIGHT / 2;
        p.rect(left, top, width, LABEL_HEIGHT, { fill: theme.card, stroke: ring, strokeWidth: 1, radius: CARD_RADIUS });
        let x = left + LABEL_PADDING_X;
        p.text(cardinality, x, centre.y, {
          font: cardinalityFont,
          color: active ? highlight : theme.text,
          background: theme.card,
        });
        if (showDetail && detail) {
          x += cardinalityWidth + LABEL_DIVIDER_GAP;
          p.rect(x, top + 4, 1, LABEL_HEIGHT - 8, { fill: theme.border });
          x += 1 + LABEL_DIVIDER_GAP;
          p.text(detail, x, centre.y, {
            font: detailFont,
            color: theme.muted,
            background: theme.card,
            maxWidth: left + width - LABEL_PADDING_X - x,
          });
        }
      }
      // Drag handles of a selected relationship, as CustomEdge's EdgeHandle.
      if (state.selected) {
        for (const { x, y, radius, adds } of dotsOf(edge, geometry)) {
          p.rect(x - radius, y - radius, radius * 2, radius * 2, { fill: adds ? theme.card : highlight, stroke: adds ? highlight : WHITE, strokeWidth: 2, radius });
        }
      }
    },
    controls: (edge, geometry, state) => (state.selected ? dotsOf(edge, geometry) : []),
  };
  return {
    renderer,
    // Lines with bends are a type of their own: with a `route`, the canvas has to lay out a line
    // before it can tell whether it is in view, which every other line should not pay for.
    bent: {
      ...renderer,
      route(edge, ends) {
        endsOf.set(edge, ends);
        const bends = usableBends(edge.data.bends);
        return bends.length > 0 ? routeThrough(ends, bends, STUB) : null;
      },
    },
    editOf: (edge, controlId) => editsOf.get(edge)?.get(controlId) ?? null,
  };
}

interface LineDot {
  id: string;
  x: number;
  y: number;
  radius: number;
  adds?: boolean;
}

type EndDirection = "left" | "right" | "up" | "down";

/** Which way a path heads as it leaves the table at one end. */
function endDirection(points: Float32Array, fromEnd: boolean): EndDirection {
  const count = points.length / 2;
  const i0 = fromEnd ? count - 1 : 0;
  const i1 = fromEnd ? count - 2 : 1;
  const dx = (points[i1 * 2] ?? 0) - (points[i0 * 2] ?? 0);
  const dy = (points[i1 * 2 + 1] ?? 0) - (points[i0 * 2 + 1] ?? 0);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "right" : "left";
  return dy >= 0 ? "down" : "up";
}

/** Square the crow's foot icons are drawn in, in flow units (one unit per viewBox unit). */
const CROWS_FOOT_BOX = 24;
const crowsFootIcons = new Map<string, IconDef>();

/**
 * A crow's foot end marker as a stroked icon, for the path heading `direction` away from the
 * table. Drawn in (u, v): u runs out from the card's edge, v across the line.
 */
function crowsFootIcon(kind: "one" | "many", direction: EndDirection): IconDef {
  const id = `crows-foot-${kind}-${direction}`;
  const cached = crowsFootIcons.get(id);
  if (cached) return cached;
  const box = CROWS_FOOT_BOX;
  const mid = box / 2;
  const at = (u: number, v: number): string => {
    switch (direction) {
      case "right":
        return `${u} ${mid + v}`;
      case "left":
        return `${box - u} ${mid + v}`;
      case "down":
        return `${mid + v} ${u}`;
      default:
        return `${mid + v} ${box - u}`;
    }
  };
  const line = (u1: number, v1: number, u2: number, v2: number) => `M${at(u1, v1)} L${at(u2, v2)}`;
  const paths =
    kind === "many"
      ? [line(1, -7, 14, 0), line(1, 7, 14, 0), line(19, -6, 19, 6)]
      : [line(9, -6, 9, 6), line(14, -6, 14, 6)];
  const icon: IconDef = { id, viewBox: box, strokeWidth: 1.5, paths };
  crowsFootIcons.set(id, icon);
  return icon;
}

/** Length of the straight run at one end of a flattened path, before its first turn. */
function straightRun(points: Float32Array, fromEnd: boolean): number {
  const count = points.length / 2;
  if (count < 2) return 0;
  const at = (i: number) => {
    const index = fromEnd ? count - 1 - i : i;
    return { x: points[index * 2] ?? 0, y: points[index * 2 + 1] ?? 0 };
  };
  const start = at(0);
  const next = at(1);
  const dx = next.x - start.x;
  const dy = next.y - start.y;
  const unit = Math.hypot(dx, dy) || 1;
  let run = 0;
  let previous = start;
  for (let i = 1; i < count; i++) {
    const point = at(i);
    const sx = point.x - previous.x;
    const sy = point.y - previous.y;
    const step = Math.hypot(sx, sy);
    // Still heading the same way as the first segment (a curve's first flattened step bends it).
    if (step > 0 && Math.abs((sx * dy - sy * dx) / (step * unit)) > 0.01) break;
    run += step;
    previous = point;
  }
  return run;
}

/** The label point plus the quarter points of the path, where CustomEdge puts its handles. */
/** The control that moves a relationship's bend sideways (`bend-x`) or up and down (`bend-y`). */
export type BendControlId = "bend-x" | "bend-y";

/**
 * The one handle a relationship line has: a dot in the middle of the segment its bend moves.
 *
 * A line between two facing sides (out of one table's right, into another's left) has a single
 * movable segment, placed by `centerX` when it is vertical or by `centerY` when it is horizontal.
 * The dot sits on that segment and is named for the direction it can move, so a drag changes only
 * the coordinate that matters and the dot can never leave the line. Every other route (both ends
 * on the same side, or an L shape) is fixed by the tables' positions, so it gets no handle.
 */
function controlPoints(geometry: { points: Float32Array; labelX: number; labelY: number }): { id: BendControlId; x: number; y: number; radius: number }[] {
  const { points, labelX, labelY } = geometry;
  const count = points.length / 2;
  if (count < 4) return [];
  const from = endDirection(points, false);
  const to = endDirection(points, true);
  const facing = (from === "right" && to === "left") || (from === "left" && to === "right") || (from === "down" && to === "up") || (from === "up" && to === "down");
  if (!facing) return [];

  const CLOSE = 0.5;
  /** The longest straight stretch on that line, leaving out the stubs at the two ends. */
  const segmentAt = (vertical: boolean) => {
    let best: { x: number; y: number; length: number } | null = null;
    for (let i = 1; i < count - 2; i++) {
      const x0 = points[i * 2] ?? 0;
      const y0 = points[i * 2 + 1] ?? 0;
      const x1 = points[i * 2 + 2] ?? 0;
      const y1 = points[i * 2 + 3] ?? 0;
      const onLine = vertical
        ? Math.abs(x0 - x1) < CLOSE && Math.abs(x0 - labelX) < CLOSE
        : Math.abs(y0 - y1) < CLOSE && Math.abs(y0 - labelY) < CLOSE;
      if (!onLine) continue;
      const length = vertical ? Math.abs(y1 - y0) : Math.abs(x1 - x0);
      if (!best || length > best.length) best = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, length };
    }
    return best;
  };

  // Ends that leave sideways usually meet on a vertical segment; ends that leave up or down, on a horizontal one.
  const sideways = from === "left" || from === "right";
  const first = segmentAt(sideways);
  const segment = first ?? segmentAt(!sideways);
  if (!segment || segment.length < 12) return [];
  const vertical = first ? sideways : !sideways;
  return [{ id: vertical ? "bend-x" : "bend-y", x: segment.x, y: segment.y, radius: 6 }];
}

/** The colour a table is shown in when it is only a few pixels big, and on the minimap. */
export function tableChipColor(node: AppNode, selected: boolean): RGBA {
  const color = parseColor(node.data.color, parseColor(colors.DEFAULT_TABLE_COLOR));
  return selected ? color : withAlpha(color, 0.7);
}

/** The colour of a drawn line: "ink" is the theme's text colour, so it shows on a light and a dark canvas. */
export function inkColor(color: string, theme: DiagramTheme): RGBA {
  return color === "ink" ? theme.text : parseColor(color, theme.text);
}

/** Lines drawn with the pen: Thoth Flow's stroke, in the theme's ink and the app's selection blue. */
function createDrawingRenderer(theme: DiagramTheme): NodeRenderer<AppDrawingNode> {
  const inked = (node: AppDrawingNode): StrokeNode => ({ ...node, data: { ...node.data, color: inkColor(node.data.color, theme) } }) as StrokeNode;
  return {
    erasable: true,
    measure: (node) => strokeRenderer.measure(node as StrokeNode),
    draw: (node, painter, state) => strokeRenderer.draw(inked(node), painter, state),
    hitTest: (node, x, y, tolerance) => strokeRenderer.hitTest?.(node as StrokeNode, x, y, tolerance) ?? true,
    resize: (node, state) => (node.draggable === false ? null : (strokeRenderer.resize?.(node as StrokeNode, state) ?? null)),
  };
}

/** The part of a drawing that lies on a card (see `drawingLayers`). The drawing itself takes the clicks. */
function createInkRenderer(theme: DiagramTheme): NodeRenderer<AppDrawingNode> {
  const { erasable, measure, draw, hitTest } = createDrawingRenderer(theme);
  return {
    erasable: erasable ?? false,
    measure,
    draw: (node, painter, state) => draw(node, painter, { ...state, selected: false }),
    hitTest: (node, x, y, tolerance) => node.data["erasing"] === true && (hitTest?.(node, x, y, tolerance) ?? false),
  };
}

export function createDiagramRenderers(
  theme: DiagramTheme,
  highlights: ColumnHighlights,
  labelScene: EdgeLabelScene,
  /** The interface language the canvas labels (badges, the unnamed-zone title) are drawn in. */
  language: string,
): { nodeTypes: NodeRenderers; edgeTypes: EdgeRenderers; tableLayout: (node: AppNode) => TableLayout; bendEdit: (edge: object, controlId: string) => BendEdit | null } {
  const t = i18n.getFixedT(language, ["editor", "common"] as const);
  const edge = createEdgeRenderer(theme, labelScene);
  const table = createTableRenderer(theme, highlights, t);
  return {
    tableLayout: table.layoutOf,
    bendEdit: edge.editOf,
    nodeTypes: {
      table: table.renderer,
      note: createNoteRenderer(theme),
      zone: createZoneRenderer(theme, t),
      drawing: createDrawingRenderer(theme),
      ink: createInkRenderer(theme),
    },
    edgeTypes: { default: edge.renderer, custom: edge.renderer, bent: edge.bent },
  };
}
