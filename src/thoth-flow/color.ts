import { type RGBA } from "./types";

const cache = new Map<string, RGBA>();

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

function parseAlpha(value: string | undefined): number {
  if (value === undefined) return 1;
  const n = Number.parseFloat(value);
  if (Number.isNaN(n)) return 1;
  return value.trim().endsWith("%") ? n / 100 : n;
}

/**
 * Parses hex, rgb()/rgba(), hsl()/hsla() and bare "H S% L%" triplets (the
 * form shadcn/Tailwind CSS variables use). Unknown input yields `fallback`.
 */
export function parseColor(input: string | undefined | null, fallback: RGBA = [0, 0, 0, 1]): RGBA {
  if (!input) return fallback;
  const key = input.trim().toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;

  let out: RGBA | null = null;

  if (key.startsWith("#")) {
    const hex = key.slice(1);
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
    if (full.length === 6 || full.length === 8) {
      const n = (i: number) => Number.parseInt(full.slice(i, i + 2), 16) / 255;
      const a = full.length === 8 ? n(6) : 1;
      if (![n(0), n(2), n(4), a].some(Number.isNaN)) out = [n(0), n(2), n(4), a];
    }
  } else {
    const fn = /^(rgba?|hsla?)\((.*)\)$/.exec(key);
    const body = fn ? fn[2] ?? "" : key;
    const kind = fn ? (fn[1] ?? "").slice(0, 3) : "hsl";
    const [main, slashAlpha] = body.split("/");
    const parts = (main ?? "").split(/[\s,]+/).filter(Boolean);
    const alpha = parseAlpha(slashAlpha ?? parts[3]);
    if (parts.length >= 3) {
      const p = parts.map((v) => Number.parseFloat(v));
      const [a, b, c] = [p[0] ?? NaN, p[1] ?? NaN, p[2] ?? NaN];
      if (![a, b, c].some(Number.isNaN)) {
        if (kind === "rgb") {
          out = [a / 255, b / 255, c / 255, alpha];
        } else {
          const [r, g, bl] = hslToRgb(((a % 360) + 360) % 360, b / 100, c / 100);
          out = [r, g, bl, alpha];
        }
      }
    }
  }

  const result = out ?? fallback;
  cache.set(key, result);
  return result;
}

export function withAlpha(color: RGBA, alpha: number): RGBA {
  return [color[0], color[1], color[2], color[3] * alpha];
}
