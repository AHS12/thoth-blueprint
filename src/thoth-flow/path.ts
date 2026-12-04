/**
 * Smooth-step edge routing.
 *
 * The routing rules are a port of `getSmoothStepPath` from @xyflow/system
 * (MIT, © webkid GmbH) so edges land exactly where XY Flow would put them.
 * Instead of an SVG path string it returns a flattened polyline the GPU
 * batch can draw as line segments.
 */
import { type EdgeGeometry, type Side, type XY } from "./types";

const DIR: Record<Side, XY> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

const dist = (a: XY, b: XY) => Math.hypot(b.x - a.x, b.y - a.y);

interface RouteInput {
  source: XY;
  sourceSide: Side;
  target: XY;
  targetSide: Side;
  centerX?: number | undefined;
  centerY?: number | undefined;
  offset?: number;
  borderRadius?: number;
}

function route({ source, sourceSide, target, targetSide, centerX: cxIn, centerY: cyIn, offset = 20 }: RouteInput) {
  const sourceDir = DIR[sourceSide];
  const targetDir = DIR[targetSide];
  const sourceGapped = { x: source.x + sourceDir.x * offset, y: source.y + sourceDir.y * offset };
  const targetGapped = { x: target.x + targetDir.x * offset, y: target.y + targetDir.y * offset };

  const horizontal = sourceSide === "left" || sourceSide === "right";
  const dir = horizontal
    ? { x: sourceGapped.x < targetGapped.x ? 1 : -1, y: 0 }
    : { x: 0, y: sourceGapped.y < targetGapped.y ? 1 : -1 };
  const axis: "x" | "y" = dir.x !== 0 ? "x" : "y";
  const currDir = dir[axis];

  let points: XY[];
  let centerX: number;
  let centerY: number;
  const sourceGapOffset = { x: 0, y: 0 };
  const targetGapOffset = { x: 0, y: 0 };

  if (sourceDir[axis] * targetDir[axis] === -1) {
    centerX = cxIn ?? (axis === "x" ? sourceGapped.x + (targetGapped.x - sourceGapped.x) * 0.5 : (sourceGapped.x + targetGapped.x) / 2);
    centerY = cyIn ?? (axis === "x" ? (sourceGapped.y + targetGapped.y) / 2 : sourceGapped.y + (targetGapped.y - sourceGapped.y) * 0.5);
    const verticalSplit = [
      { x: centerX, y: sourceGapped.y },
      { x: centerX, y: targetGapped.y },
    ];
    const horizontalSplit = [
      { x: sourceGapped.x, y: centerY },
      { x: targetGapped.x, y: centerY },
    ];
    if (sourceDir[axis] === currDir) {
      points = axis === "x" ? verticalSplit : horizontalSplit;
    } else {
      points = axis === "x" ? horizontalSplit : verticalSplit;
    }
  } else {
    const sourceTarget = [{ x: sourceGapped.x, y: targetGapped.y }];
    const targetSource = [{ x: targetGapped.x, y: sourceGapped.y }];
    if (axis === "x") {
      points = sourceDir.x === currDir ? targetSource : sourceTarget;
    } else {
      points = sourceDir.y === currDir ? sourceTarget : targetSource;
    }

    if (sourceSide === targetSide) {
      const diff = Math.abs(source[axis] - target[axis]);
      if (diff <= offset) {
        const gapOffset = Math.min(offset - 1, offset - diff);
        if (sourceDir[axis] === currDir) {
          sourceGapOffset[axis] = (sourceGapped[axis] > source[axis] ? -1 : 1) * gapOffset;
        } else {
          targetGapOffset[axis] = (targetGapped[axis] > target[axis] ? -1 : 1) * gapOffset;
        }
      }
    } else {
      const opposite: "x" | "y" = axis === "x" ? "y" : "x";
      const isSameDir = sourceDir[axis] === targetDir[opposite];
      const gt = sourceGapped[opposite] > targetGapped[opposite];
      const lt = sourceGapped[opposite] < targetGapped[opposite];
      const flip =
        (sourceDir[axis] === 1 && ((!isSameDir && gt) || (isSameDir && lt))) ||
        (sourceDir[axis] !== 1 && ((!isSameDir && lt) || (isSameDir && gt)));
      if (flip) points = axis === "x" ? sourceTarget : targetSource;
    }

    const sourceGapPoint = { x: sourceGapped.x + sourceGapOffset.x, y: sourceGapped.y + sourceGapOffset.y };
    const targetGapPoint = { x: targetGapped.x + targetGapOffset.x, y: targetGapped.y + targetGapOffset.y };
    const first = points[0] ?? sourceGapPoint;
    const maxX = Math.max(Math.abs(sourceGapPoint.x - first.x), Math.abs(targetGapPoint.x - first.x));
    const maxY = Math.max(Math.abs(sourceGapPoint.y - first.y), Math.abs(targetGapPoint.y - first.y));
    if (maxX >= maxY) {
      centerX = (sourceGapPoint.x + targetGapPoint.x) / 2;
      centerY = first.y;
    } else {
      centerX = first.x;
      centerY = (sourceGapPoint.y + targetGapPoint.y) / 2;
    }
  }

  return {
    points: [
      source,
      { x: sourceGapped.x + sourceGapOffset.x, y: sourceGapped.y + sourceGapOffset.y },
      ...points,
      { x: targetGapped.x + targetGapOffset.x, y: targetGapped.y + targetGapOffset.y },
      target,
    ],
    centerX,
    centerY,
  };
}

const BEND_STEPS = 6;

export function smoothStepGeometry(input: RouteInput): EdgeGeometry {
  const { points, centerX, centerY } = route(input);
  const radius = input.borderRadius ?? 5;
  const flat: number[] = [];
  const push = (x: number, y: number) => {
    const n = flat.length;
    if (n >= 2 && flat[n - 2] === x && flat[n - 1] === y) return;
    flat.push(x, y);
  };

  for (let i = 0; i < points.length; i++) {
    const p = points[i] as XY;
    if (i === 0 || i === points.length - 1) {
      push(p.x, p.y);
      continue;
    }
    const a = points[i - 1] as XY;
    const c = points[i + 1] as XY;
    const straight = (a.x === p.x && p.x === c.x) || (a.y === p.y && p.y === c.y);
    const bend = Math.min(dist(a, p) / 2, dist(p, c) / 2, radius);
    if (straight || bend <= 0) {
      push(p.x, p.y);
      continue;
    }
    // Same construction as XY Flow: a quadratic curve with the corner as control point.
    const inLen = dist(a, p);
    const outLen = dist(p, c);
    const sx = p.x + ((a.x - p.x) / inLen) * bend;
    const sy = p.y + ((a.y - p.y) / inLen) * bend;
    const ex = p.x + ((c.x - p.x) / outLen) * bend;
    const ey = p.y + ((c.y - p.y) / outLen) * bend;
    for (let s = 0; s <= BEND_STEPS; s++) {
      const t = s / BEND_STEPS;
      const u = 1 - t;
      push(u * u * sx + 2 * u * t * p.x + t * t * ex, u * u * sy + 2 * u * t * p.y + t * t * ey);
    }
  }

  const pts = new Float32Array(flat);
  let length = 0;
  for (let i = 2; i < pts.length; i += 2) {
    length += Math.hypot((pts[i] as number) - (pts[i - 2] as number), (pts[i + 1] as number) - (pts[i - 1] as number));
  }

  return {
    points: pts,
    length,
    labelX: centerX,
    labelY: centerY,
    pointAt(distance: number): XY {
      let remaining = Math.max(0, Math.min(distance, length));
      for (let i = 2; i < pts.length; i += 2) {
        const x0 = pts[i - 2] as number;
        const y0 = pts[i - 1] as number;
        const x1 = pts[i] as number;
        const y1 = pts[i + 1] as number;
        const seg = Math.hypot(x1 - x0, y1 - y0);
        if (remaining <= seg && seg > 0) {
          const t = remaining / seg;
          return { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t };
        }
        remaining -= seg;
      }
      return { x: pts[pts.length - 2] ?? 0, y: pts[pts.length - 1] ?? 0 };
    },
  };
}

/** Squared distance from a point to the polyline, in flow units. */
export function distanceToPolylineSq(pts: Float32Array, px: number, py: number): number {
  let best = Infinity;
  for (let i = 2; i < pts.length; i += 2) {
    const x0 = pts[i - 2] as number;
    const y0 = pts[i - 1] as number;
    const dx = (pts[i] as number) - x0;
    const dy = (pts[i + 1] as number) - y0;
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / len));
    const ex = x0 + dx * t - px;
    const ey = y0 + dy * t - py;
    const d = ex * ex + ey * ey;
    if (d < best) best = d;
  }
  return best;
}
