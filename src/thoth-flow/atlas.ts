/**
 * Text measurement and the glyph-run atlas.
 *
 * Strings are rasterised by the browser's own text engine (Canvas 2D) at the
 * exact device-pixel size they will appear on screen, then drawn 1:1 as
 * textured quads snapped to the pixel grid. That gives the same fonts,
 * shaping and Unicode coverage as HTML, and no scaling blur.
 */
import { type FontSpec, type IconDef, type RGBA } from "./types";

function cssColor(color: RGBA): string {
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return `rgba(${c(color[0])},${c(color[1])},${c(color[2])},${color[3]})`;
}

export function fontCss(font: FontSpec, px: number = font.size): string {
  return `${font.weight ?? 400} ${px}px ${font.family}`;
}

interface FontMetrics {
  ascent: number;
  descent: number;
}

let measureCtx: CanvasRenderingContext2D | null = null;
const widthCache = new Map<string, Map<string, number>>();
const metricsCache = new Map<string, FontMetrics>();

function getMeasureCtx(): CanvasRenderingContext2D {
  if (!measureCtx) {
    measureCtx = document.createElement("canvas").getContext("2d");
    if (!measureCtx) throw new Error("thoth-flow: 2D canvas is unavailable");
  }
  return measureCtx;
}

export function clearTextCaches(): void {
  widthCache.clear();
  metricsCache.clear();
}

/** Width of `str` in flow units. */
export function measureText(str: string, font: FontSpec): number {
  const css = fontCss(font);
  let perFont = widthCache.get(css);
  if (!perFont) {
    perFont = new Map();
    widthCache.set(css, perFont);
  }
  let width = perFont.get(str);
  if (width === undefined) {
    const ctx = getMeasureCtx();
    ctx.font = css;
    width = ctx.measureText(str).width;
    if (perFont.size > 50000) perFont.clear();
    perFont.set(str, width);
  }
  return width;
}

export function fontMetrics(font: FontSpec): FontMetrics {
  const css = fontCss(font);
  let m = metricsCache.get(css);
  if (!m) {
    const ctx = getMeasureCtx();
    ctx.font = css;
    const tm = ctx.measureText("Hg");
    m = {
      ascent: tm.fontBoundingBoxAscent ?? tm.actualBoundingBoxAscent ?? font.size * 0.8,
      descent: tm.fontBoundingBoxDescent ?? tm.actualBoundingBoxDescent ?? font.size * 0.2,
    };
    metricsCache.set(css, m);
  }
  return m;
}

/** Truncates with an ellipsis so the result fits `maxWidth`. */
export function fitText(str: string, font: FontSpec, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (measureText(str, font) <= maxWidth) return str;
  const chars = [...str];
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measureText(chars.slice(0, mid).join("") + "…", font) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? "" : chars.slice(0, lo).join("").trimEnd() + "…";
}

/** Greedy wrap that also breaks over-long words, like CSS `break-words`. */
export function wrapText(str: string, font: FontSpec, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  for (const paragraph of str.split("\n")) {
    let line = "";
    const tokens = paragraph.split(/(\s+)/);
    for (const token of tokens) {
      if (measureText(line + token, font) <= maxWidth) {
        line += token;
        continue;
      }
      if (line.trim() !== "") {
        lines.push(line.trimEnd());
        line = "";
      }
      let rest = token.trimStart();
      while (rest !== "" && measureText(rest, font) > maxWidth) {
        const chars = [...rest];
        let n = chars.length - 1;
        while (n > 1 && measureText(chars.slice(0, n).join(""), font) > maxWidth) n--;
        lines.push(chars.slice(0, n).join(""));
        rest = chars.slice(n).join("");
      }
      line = rest;
    }
    lines.push(line.trimEnd());
  }
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  const last = kept[maxLines - 1] ?? "";
  kept[maxLines - 1] = fitText(last + "…", font, maxWidth);
  return kept;
}

export interface AtlasEntry {
  /** Pixel rectangle inside the atlas. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Device pixels from the quad's top edge down to the text baseline. */
  baseline: number;
  /** Device-pixel scale the entry was rasterised at. */
  scale: number;
  /** True when the cell holds final colours (text over its background), not a coverage mask. */
  opaque: boolean;
}

const PAD = 1;

export class Atlas {
  readonly size: number;
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private exact = new Map<string, AtlasEntry>();
  private latest = new Map<string, AtlasEntry>();
  private shelfX = 0;
  private shelfY = 0;
  private shelfH = 0;
  private dirtyTop = Infinity;
  private dirtyBottom = -Infinity;
  private needsFullUpload = true;
  /** Opaque scratch surface: browsers only use subpixel text anti-aliasing on opaque canvases. */
  private scratch: HTMLCanvasElement | null = null;
  private scratchCtx: CanvasRenderingContext2D | null = null;
  /** Rasterisations performed since `beginFrame`. */
  rasterised = 0;
  full = false;

  constructor(size: number) {
    this.size = size;
    this.canvas = document.createElement("canvas");
    this.canvas.width = size;
    this.canvas.height = size;
    const ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("thoth-flow: 2D canvas is unavailable");
    this.ctx = ctx;
    this.ctx.fillStyle = "#fff";
    this.ctx.strokeStyle = "#fff";
    this.ctx.textBaseline = "alphabetic";
  }

  beginFrame(): void {
    this.rasterised = 0;
    this.full = false;
  }

  reset(): void {
    this.exact.clear();
    this.latest.clear();
    this.shelfX = 0;
    this.shelfY = 0;
    this.shelfH = 0;
    this.ctx.clearRect(0, 0, this.size, this.size);
    this.dirtyTop = Infinity;
    this.dirtyBottom = -Infinity;
    this.needsFullUpload = true;
  }

  private allocate(w: number, h: number): { x: number; y: number } | null {
    if (w > this.size || h > this.size) return null;
    if (this.shelfX + w > this.size) {
      this.shelfY += this.shelfH;
      this.shelfX = 0;
      this.shelfH = 0;
    }
    if (this.shelfY + h > this.size) return null;
    const pos = { x: this.shelfX, y: this.shelfY };
    this.shelfX += w;
    if (h > this.shelfH) this.shelfH = h;
    if (pos.y < this.dirtyTop) this.dirtyTop = pos.y;
    if (pos.y + h > this.dirtyBottom) this.dirtyBottom = pos.y + h;
    return pos;
  }

  /**
   * Returns the atlas entry for a string at `scale` (device px per flow unit).
   * When the per-frame raster budget is spent it returns the most recent entry
   * at another scale, which the caller stretches until the exact one is ready.
   */
  text(str: string, font: FontSpec, scale: number, budget: number, color?: RGBA, background?: RGBA): AtlasEntry | null {
    const opaque = color !== undefined && background !== undefined && background[3] >= 0.999;
    const base = opaque ? `${fontCss(font)}|${cssColor(color)}|${cssColor(background)}|${str}` : `${fontCss(font)}|${str}`;
    const key = `${scale.toFixed(3)}|${base}`;
    const hit = this.exact.get(key);
    if (hit) return hit;

    const previous = this.latest.get(base);
    if (previous && this.rasterised >= budget) return previous;

    const metrics = fontMetrics(font);
    let ascent = Math.ceil(metrics.ascent * scale);
    let descent = Math.ceil(metrics.descent * scale);
    if (opaque) {
      // An opaque cell paints its background too, so keep it as tight as the
      // ink: a full line box would paint over neighbouring lines and borders.
      const scratch = this.scratchSurface(1, 1);
      scratch.font = fontCss(font, font.size * scale);
      const ink = scratch.measureText(str);
      ascent = Math.min(ascent, Math.ceil(ink.actualBoundingBoxAscent) + 1);
      descent = Math.min(descent, Math.ceil(ink.actualBoundingBoxDescent) + 1);
    }
    const w = Math.ceil(measureText(str, font) * scale) + PAD * 2 + 1;
    const h = ascent + descent + PAD * 2;
    const pos = this.allocate(w, h);
    if (!pos) {
      this.full = true;
      return previous ?? null;
    }
    if (opaque) {
      const scratch = this.scratchSurface(w, h);
      scratch.fillStyle = cssColor(background);
      scratch.fillRect(0, 0, w, h);
      scratch.fillStyle = cssColor(color);
      scratch.font = fontCss(font, font.size * scale);
      scratch.fillText(str, PAD, PAD + ascent);
      this.ctx.clearRect(pos.x, pos.y, w, h);
      this.ctx.drawImage(scratch.canvas, 0, 0, w, h, pos.x, pos.y, w, h);
    } else {
      this.ctx.font = fontCss(font, font.size * scale);
      this.ctx.fillText(str, pos.x + PAD, pos.y + PAD + ascent);
    }
    this.rasterised++;

    const entry: AtlasEntry = { x: pos.x, y: pos.y, w, h, baseline: PAD + ascent, scale, opaque };
    this.exact.set(key, entry);
    this.latest.set(base, entry);
    return entry;
  }

  private scratchSurface(w: number, h: number): CanvasRenderingContext2D {
    if (!this.scratch || !this.scratchCtx) {
      this.scratch = document.createElement("canvas");
      this.scratchCtx = this.scratch.getContext("2d", { alpha: false });
      if (!this.scratchCtx) throw new Error("thoth-flow: 2D canvas is unavailable");
    }
    if (this.scratch.width < w || this.scratch.height < h) {
      // Resizing resets the context state, so text settings are reapplied by the caller.
      this.scratch.width = Math.max(this.scratch.width, w, 256);
      this.scratch.height = Math.max(this.scratch.height, h, 64);
    }
    this.scratchCtx.textBaseline = "alphabetic";
    return this.scratchCtx;
  }

  icon(icon: IconDef, sizePx: number): AtlasEntry | null {
    const px = Math.max(1, Math.round(sizePx));
    const key = `icon|${icon.id}|${px}`;
    const hit = this.exact.get(key);
    if (hit) return hit;
    const w = px + PAD * 2;
    const pos = this.allocate(w, w);
    if (!pos) {
      this.full = true;
      return null;
    }
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(pos.x + PAD, pos.y + PAD);
    ctx.scale(px / icon.viewBox, px / icon.viewBox);
    ctx.lineWidth = icon.strokeWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const d of icon.paths) ctx.stroke(new Path2D(d));
    ctx.restore();
    this.rasterised++;
    const entry: AtlasEntry = { x: pos.x, y: pos.y, w, h: w, baseline: PAD, scale: px, opaque: false };
    this.exact.set(key, entry);
    return entry;
  }

  /** Uploads whatever changed since the last call. */
  upload(gl: WebGL2RenderingContext, forceFull = false): void {
    if (forceFull) this.needsFullUpload = true;
    if (this.needsFullUpload) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas);
      this.needsFullUpload = false;
    } else if (this.dirtyBottom > this.dirtyTop) {
      const top = this.dirtyTop;
      const height = this.dirtyBottom - top;
      const pixels = this.ctx.getImageData(0, top, this.size, height);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, top, this.size, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels.data);
    }
    this.dirtyTop = Infinity;
    this.dirtyBottom = -Infinity;
  }
}
