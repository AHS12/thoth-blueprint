/**
 * The retained drawing commands a node or edge renderer produces. The engine
 * replays them into the GPU batch every frame, and the SVG exporter turns the
 * same list into vector markup.
 */
import { fitText, measureText } from "./atlas";
import { type FontSpec, type IconDef, type Painter, type RectStyle, type RGBA, type ShadowStyle, type TextStyle } from "./types";

export type Cmd =
  | { k: 0; x: number; y: number; w: number; h: number; fill: RGBA; stroke: RGBA; sw: number; r: readonly [number, number, number, number]; dash: number }
  | { k: 1; x: number; y: number; str: string; font: FontSpec; color: RGBA; width: number; bg: RGBA | undefined }
  | { k: 3; x: number; y: number; w: number; h: number; color: RGBA; r: number; blur: number }
  | { k: 4; x: number; y: number; size: number; icon: IconDef; color: RGBA };

const CLEAR: RGBA = [0, 0, 0, 0];

export class Recorder implements Painter {
  cmds: Cmd[] = [];

  rect(x: number, y: number, w: number, h: number, style: RectStyle): void {
    const r = style.radius ?? 0;
    const sw = style.stroke ? style.strokeWidth ?? 1 : 0;
    this.cmds.push({
      k: 0, x, y, w, h,
      fill: style.fill ?? CLEAR,
      stroke: style.stroke ?? style.fill ?? CLEAR,
      sw,
      r: typeof r === "number" ? [r, r, r, r] : r,
      dash: style.dash ?? 0,
    });
  }

  shadow(x: number, y: number, w: number, h: number, style: ShadowStyle): void {
    const spread = style.spread ?? 0;
    this.cmds.push({
      k: 3,
      x: x + (style.offsetX ?? 0) - spread,
      y: y + (style.offsetY ?? 0) - spread,
      w: w + spread * 2,
      h: h + spread * 2,
      color: style.color,
      r: Math.max(0, (style.radius ?? 0) + spread),
      blur: style.blur,
    });
  }

  text(str: string, x: number, yCenter: number, style: TextStyle): number {
    const shown = style.maxWidth !== undefined ? fitText(str, style.font, style.maxWidth) : str;
    if (shown === "") return 0;
    const width = measureText(shown, style.font);
    const left = style.align === "center" ? x - width / 2 : style.align === "right" ? x - width : x;
    this.cmds.push({ k: 1, x: left, y: yCenter, str: shown, font: style.font, color: style.color, width, bg: style.background });
    return width;
  }

  icon(icon: IconDef, x: number, y: number, size: number, color: RGBA): void {
    this.cmds.push({ k: 4, x, y, size, icon, color });
  }

  measureText(str: string, font: FontSpec): number {
    return measureText(str, font);
  }
}
