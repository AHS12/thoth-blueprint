import { type XY } from "thoth-flow";

/**
 * Relationship lines with several bends.
 *
 * A bend is a point the line passes through. The line itself stays made of horizontal and vertical
 * runs: `routeThrough` adds the corners between the bends, so a line keeps its look when a table or
 * a bend moves. Only the bends are stored.
 */

type Side = "left" | "right" | "top" | "bottom";

export interface LineEnds {
  source: XY;
  target: XY;
  sourceSide: Side;
  targetSide: Side;
}

const DIRECTION: Record<Side, XY> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

/** A bend closer in front of a table than this is reached by going out the full stub first. */
const MIN_RUN = 12;
/** Shortest straight run that gets a dot for adding a bend. */
const MIN_ADD_RUN = 36;
/** A dragged bend lines up with its neighbours when it comes this close. */
const SNAP = 6;

const same = (a: XY, b: XY) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;
const dot = (a: XY, b: XY) => a.x * b.x + a.y * b.y;
const unit = (a: XY, b: XY): XY => ({ x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) });
const middle = (a: XY, b: XY): XY => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The stored bends of a line, leaving out anything unusable (imported files are not trusted). */
export function usableBends(value: unknown): XY[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((point: unknown) => {
    const { x, y } = (point ?? {}) as Partial<XY>;
    return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y) ? [{ x, y }] : [];
  });
}

/** Removes everything the user changed about a line's route, from an edge's data or a field reference. */
export function withoutRoute<T extends { centerX?: number; centerY?: number; bends?: XY[] }>(data: T): Omit<T, "centerX" | "centerY" | "bends"> {
  const { centerX: _centerX, centerY: _centerY, bends: _bends, ...rest } = data;
  return rest;
}

export const hasRoute = (data: { centerX?: number | undefined; centerY?: number | undefined; bends?: XY[] | undefined } | undefined): boolean =>
  data?.centerX !== undefined || data?.centerY !== undefined || usableBends(data?.bends).length > 0;

/** Repeated points and points in the middle of a straight run are dropped; a run that turns back is kept. */
function simplify(points: readonly XY[]): XY[] {
  const out: XY[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && same(last, point)) continue;
    const before = out[out.length - 2];
    if (before && last) {
      const a = unit(before, last);
      const b = unit(last, point);
      if (a.x === b.x && a.y === b.y && (a.x === 0 || a.y === 0)) out.pop();
    }
    out.push(point);
  }
  return out;
}

/** Where a line has come out of its table and may turn. */
function tipOf(end: XY, side: Side, stub: number, next: XY): XY {
  const out = DIRECTION[side];
  const ahead = (next.x - end.x) * out.x + (next.y - end.y) * out.y;
  const run = ahead >= MIN_RUN ? Math.min(stub, ahead) : stub;
  return { x: end.x + out.x * run, y: end.y + out.y * run };
}

/** The neatest right-angled way from one point to another: no turning back, as few corners as possible. */
function connect(from: XY, heading: XY, to: XY, arrival: XY | null): XY[] {
  const centre = middle(from, to);
  const ways: XY[][] = [
    [from, { x: to.x, y: from.y }, to],
    [from, { x: from.x, y: to.y }, to],
    [from, { x: centre.x, y: from.y }, { x: centre.x, y: to.y }, to],
    [from, { x: from.x, y: centre.y }, { x: to.x, y: centre.y }, to],
  ];
  let best = ways[0] as XY[];
  let bestCost = Infinity;
  for (const way of ways) {
    const points = simplify(way);
    if (points.length < 2) return points;
    const first = dot(unit(points[0] as XY, points[1] as XY), heading);
    const last = arrival ? dot(unit(points[points.length - 2] as XY, points[points.length - 1] as XY), arrival) : 1;
    const cost = points.length + (first < 0 ? 20 : first === 0 ? 1 : 0) + (last < 0 ? 20 : last === 0 ? 1 : 0);
    if (cost < bestCost) {
      bestCost = cost;
      best = points;
    }
  }
  return best;
}

/** The line through its bends, one piece per stretch: table to bend, bend to bend, bend to table. */
function legsThrough(ends: LineEnds, bends: readonly XY[], stub: number): XY[][] {
  const start = tipOf(ends.source, ends.sourceSide, stub, bends[0] ?? ends.target);
  const finish = tipOf(ends.target, ends.targetSide, stub, bends[bends.length - 1] ?? ends.source);
  const out = DIRECTION[ends.targetSide];
  const arrival = { x: -out.x, y: -out.y };
  const legs: XY[][] = [];
  let at = start;
  let heading = DIRECTION[ends.sourceSide];
  for (const stop of [...bends, finish]) {
    const leg = connect(at, heading, stop, stop === finish ? arrival : null);
    legs.push(leg);
    if (leg.length > 1) heading = unit(leg[leg.length - 2] as XY, leg[leg.length - 1] as XY);
    at = stop;
  }
  return legs;
}

/** The corners of a line through its bends, without the two ends. */
export function routeThrough(ends: LineEnds, bends: readonly XY[], stub: number): XY[] {
  return simplify([ends.source, ...legsThrough(ends, bends, stub).flat(), ends.target]).slice(1, -1);
}

/** A change to a line's bends that dragging one of its dots makes: `bends[index]` follows the pointer. */
export interface BendEdit {
  bends: XY[];
  index: number;
  /** The line's two ends, which bends line up with too. */
  ends: readonly [XY, XY];
}

interface Run {
  from: XY;
  to: XY;
}

const lengthOf = (run: Run) => Math.abs(run.to.x - run.from.x) + Math.abs(run.to.y - run.from.y);

/** Dots for adding a bend to a line that has some: one on the longest run of each stretch. */
export function addDotsBetween(ends: LineEnds, bends: readonly XY[], stub: number): { at: XY; edit: BendEdit }[] {
  return legsThrough(ends, bends, stub).flatMap((leg, index) => {
    let longest: Run | null = null;
    for (let i = 1; i < leg.length; i++) {
      const run = { from: leg[i - 1] as XY, to: leg[i] as XY };
      if (!longest || lengthOf(run) > lengthOf(longest)) longest = run;
    }
    if (!longest || lengthOf(longest) < MIN_ADD_RUN) return [];
    const at = middle(longest.from, longest.to);
    return [{ at, edit: { bends: [...bends.slice(0, index), at, ...bends.slice(index)], index, ends: [ends.source, ends.target] as const } }];
  });
}

/** The straight runs of a drawn line; the rounded corners between them are left out. */
function straightRuns(points: Float32Array): Run[] {
  const runs: Run[] = [];
  let joined = false;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const from = { x: points[i] as number, y: points[i + 1] as number };
    const to = { x: points[i + 2] as number, y: points[i + 3] as number };
    const level = Math.abs(from.y - to.y) < 0.01;
    const upright = Math.abs(from.x - to.x) < 0.01;
    if (level && upright) continue;
    if ((!level && !upright) || lengthOf({ from, to }) < 1) {
      joined = false;
      continue;
    }
    const last = runs[runs.length - 1];
    if (joined && last && (level ? Math.abs(last.from.y - to.y) < 0.01 : Math.abs(last.from.x - to.x) < 0.01)) last.to = to;
    else runs.push({ from, to });
    joined = true;
  }
  return runs;
}

/**
 * Dots for the first bend of a line that is still routed by itself: one on each straight run. The
 * line's other runs become bends with it, so its shape stays as it was apart from the dragged dot.
 */
export function addDotsAlong(points: Float32Array, stub: number): { at: XY; edit: BendEdit }[] {
  const runs = straightRuns(points);
  if (runs.length === 0) return [];
  const last = runs.length - 1;
  const ends = [
    { x: points[0] as number, y: points[1] as number },
    { x: points[points.length - 2] as number, y: points[points.length - 1] as number },
  ] as const;
  return runs.flatMap((run, i) => {
    // The stub at a table holds the cardinality chip, so the dot goes beyond it.
    const length = lengthOf(run);
    const before = i === 0 ? stub : 0;
    const after = i === last ? stub : 0;
    if (length - before - after < MIN_ADD_RUN) return [];
    const way = unit(run.from, run.to);
    const along = (before + length - after) / 2;
    const at = { x: run.from.x + way.x * along, y: run.from.y + way.y * along };
    const bends: XY[] = [];
    let index = 0;
    runs.forEach((other, j) => {
      if (j === i) {
        index = bends.length;
        bends.push(at);
      } else if (j > 0 && j < last) bends.push(middle(other.from, other.to));
    });
    return [{ at, edit: { bends, index, ends } }];
  });
}

/** The bends while one is dragged to `to`. It lines up with its neighbours when it comes close. */
export function dragBend({ bends, index, ends }: BendEdit, to: XY): XY[] {
  const neighbours = [bends[index - 1] ?? ends[0], bends[index + 1] ?? ends[1]];
  const line = (axis: "x" | "y") => neighbours.find((point) => Math.abs(point[axis] - to[axis]) <= SNAP)?.[axis] ?? Math.round(to[axis] * 100) / 100;
  const next = [...bends];
  next[index] = { x: line("x"), y: line("y") };
  return next;
}

/** The bends when the drag ends. A bend dropped on a neighbouring one is removed. */
export function dropBend(edit: BendEdit, to: XY): XY[] {
  const next = dragBend(edit, to);
  const dropped = next[edit.index] as XY;
  const onNeighbour = [next[edit.index - 1], next[edit.index + 1]].some((point) => point !== undefined && Math.hypot(point.x - dropped.x, point.y - dropped.y) <= SNAP * 1.5);
  return onNeighbour ? next.filter((_, i) => i !== edit.index) : next;
}
