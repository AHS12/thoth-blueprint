import { type AppDrawingNode } from "@/lib/types";
import { type FlowNode, type Rect, type StrokePoint } from "thoth-flow";

/**
 * Where drawings lie on the canvas.
 *
 * Relationship lines go around every node in front of them, and they must not go around ink. So a
 * drawing lies behind the tables and notes (and in front of the zones). Ink on a card would be
 * hidden there, so the part on the card is drawn again on top, by a node that covers exactly the
 * card: lines already go around that, so nothing moves.
 */

/** In front of the zones (-1), behind everything else. */
const BEHIND_CARDS = -0.5;
const ON_CARDS = 1;

/** The stretch of a segment inside a box, as two fractions of its length, or null. */
function insideSpan(ax: number, ay: number, bx: number, by: number, width: number, height: number): [number, number] | null {
  let from = 0;
  let to = 1;
  const dx = bx - ax;
  const dy = by - ay;
  for (const [step, room] of [[-dx, ax], [dx, width - ax], [-dy, ay], [dy, height - ay]] as const) {
    if (step === 0) {
      if (room < 0) return null;
      continue;
    }
    const at = room / step;
    if (step < 0) from = Math.max(from, at);
    else to = Math.min(to, at);
    if (from > to) return null;
  }
  return [from, to];
}

/** The parts of a line inside a box of this size at the origin. */
export function clipLine(points: readonly StrokePoint[], width: number, height: number): StrokePoint[][] {
  const only = points[0];
  if (points.length === 1 && only) return only[0] >= 0 && only[1] >= 0 && only[0] <= width && only[1] <= height ? [[only]] : [];
  const runs: StrokePoint[][] = [];
  let run: StrokePoint[] | null = null;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as StrokePoint;
    const b = points[i] as StrokePoint;
    const span = insideSpan(a[0], a[1], b[0], b[1], width, height);
    if (!span) {
      run = null;
      continue;
    }
    const at = (t: number): StrokePoint => {
      if (t === 0) return a;
      if (t === 1) return b;
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      return a[2] === undefined || b[2] === undefined ? [x, y] : [x, y, a[2] + (b[2] - a[2]) * t];
    };
    if (!run || span[0] > 0) {
      run = [at(span[0])];
      runs.push(run);
    }
    run.push(at(span[1]));
    if (span[1] < 1) run = null;
  }
  return runs;
}

/** The nodes that show one drawing. `erasing` lets the eraser reach the ink on the cards too. */
export function layDrawing(drawing: AppDrawingNode, cards: readonly Rect[], erasing: boolean): FlowNode[] {
  const { size, points } = drawing.data;
  const { x, y } = drawing.position;
  const width = drawing.width ?? size[0];
  const height = drawing.height ?? size[1];
  const touched = cards.filter((card) => x < card.x + card.width && card.x < x + width && y < card.y + card.height && card.y < y + height);
  // Ink wholly on one card takes no room of its own, so the drawing itself can be on top.
  if (touched.some((card) => x >= card.x && y >= card.y && x + width <= card.x + card.width && y + height <= card.y + card.height)) {
    return [{ ...drawing, zIndex: ON_CARDS }];
  }
  const pieces = touched.flatMap((card, c) => {
    const onCard = points.map(([px, py, pressure]): StrokePoint => {
      const at = [x + (px * width) / size[0] - card.x, y + (py * height) / size[1] - card.y] as const;
      return pressure === undefined ? at : [...at, pressure];
    });
    return clipLine(onCard, card.width, card.height).map(
      (run, r): FlowNode => ({
        id: `${drawing.id}@${c}.${r}`,
        type: "ink",
        position: { x: card.x, y: card.y },
        width: card.width,
        height: card.height,
        zIndex: ON_CARDS,
        draggable: false,
        ...(drawing.deletable !== undefined ? { deletable: drawing.deletable } : {}),
        data: { ...drawing.data, points: run, size: [card.width, card.height], erasing },
      }),
    );
  });
  return [{ ...drawing, zIndex: BEHIND_CARDS }, ...pieces];
}
