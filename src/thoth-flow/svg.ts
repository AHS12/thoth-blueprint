/** Turns display lists and edge polylines into SVG markup (vector export). */
import { fontMetrics } from "./atlas";
import { type Cmd } from "./display-list";
import { type RGBA } from "./types";

const n = (value: number) => (Math.round(value * 100) / 100).toString();

function rgb(color: RGBA): string {
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return `rgb(${c(color[0])},${c(color[1])},${c(color[2])})`;
}

function paint(attribute: "fill" | "stroke", color: RGBA): string {
  if (color[3] <= 0) return `${attribute}="none"`;
  const opacity = color[3] < 1 ? ` ${attribute}-opacity="${n(color[3])}"` : "";
  return `${attribute}="${rgb(color)}"${opacity}`;
}

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Path for a rectangle with per-corner radii [topLeft, topRight, bottomRight, bottomLeft]. */
function roundedRectPath(x: number, y: number, w: number, h: number, r: readonly [number, number, number, number]): string {
  const fit = Math.min(
    1,
    w / Math.max(r[0] + r[1], 1e-6),
    w / Math.max(r[3] + r[2], 1e-6),
    h / Math.max(r[0] + r[3], 1e-6),
    h / Math.max(r[1] + r[2], 1e-6),
  );
  const [tl, tr, br, bl] = [r[0] * fit, r[1] * fit, r[2] * fit, r[3] * fit];
  return (
    `M${n(x + tl)} ${n(y)}H${n(x + w - tr)}` + (tr ? `A${n(tr)} ${n(tr)} 0 0 1 ${n(x + w)} ${n(y + tr)}` : "") +
    `V${n(y + h - br)}` + (br ? `A${n(br)} ${n(br)} 0 0 1 ${n(x + w - br)} ${n(y + h)}` : "") +
    `H${n(x + bl)}` + (bl ? `A${n(bl)} ${n(bl)} 0 0 1 ${n(x)} ${n(y + h - bl)}` : "") +
    `V${n(y + tl)}` + (tl ? `A${n(tl)} ${n(tl)} 0 0 1 ${n(x + tl)} ${n(y)}` : "") + "Z"
  );
}

/** Markup for one display list, placed at (ox, oy). Shadows are omitted to keep the file light. */
export function commandsToSvg(list: readonly Cmd[], ox: number, oy: number): string {
  let out = "";
  for (const c of list) {
    if (c.k === 0) {
      // The GPU draws strokes inside the box; SVG centres them on the outline.
      const inset = c.sw / 2;
      const r = c.r.map((v) => Math.max(0, v - inset)) as unknown as [number, number, number, number];
      const path = roundedRectPath(ox + c.x + inset, oy + c.y + inset, Math.max(0, c.w - c.sw), Math.max(0, c.h - c.sw), r);
      const stroke = c.sw > 0 ? ` ${paint("stroke", c.stroke)} stroke-width="${n(c.sw)}"${c.dash > 0 ? ` stroke-dasharray="${n(c.dash)} ${n(c.dash * 0.6)}"` : ""}` : "";
      out += `<path d="${path}" ${paint("fill", c.fill)}${stroke}/>`;
    } else if (c.k === 1) {
      const metrics = fontMetrics(c.font);
      const baseline = oy + c.y + (metrics.ascent - metrics.descent) / 2;
      out +=
        `<text x="${n(ox + c.x)}" y="${n(baseline)}" font-family="${escapeXml(c.font.family)}" font-size="${n(c.font.size)}"` +
        ` font-weight="${c.font.weight ?? 400}" ${paint("fill", c.color)} xml:space="preserve">${escapeXml(c.str)}</text>`;
    } else if (c.k === 4) {
      const scale = c.size / c.icon.viewBox;
      out +=
        `<g transform="translate(${n(ox + c.x)} ${n(oy + c.y)}) scale(${n(scale)})" fill="none" ${paint("stroke", c.color)}` +
        ` stroke-width="${n(c.icon.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round">` +
        c.icon.paths.map((d) => `<path d="${d}"/>`).join("") +
        "</g>";
    }
  }
  return out;
}

export function polylineToSvg(points: Float32Array, color: RGBA, width: number): string {
  let d = "";
  for (let i = 0; i < points.length; i += 2) d += `${i === 0 ? "M" : "L"}${n(points[i] as number)} ${n(points[i + 1] as number)}`;
  return `<path d="${d}" fill="none" ${paint("stroke", color)} stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}
