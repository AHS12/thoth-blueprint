import type { PseudoLocale } from "./locales";

/**
 * Development-only pseudo-translations, built from the English resources at runtime.
 *
 * - `en-XA`: every letter accented and the text padded by about a third, inside brackets. Text in
 *   the interface that is still plain ASCII was not moved into a translation file, and the padding
 *   shows where longer languages (German) will overflow.
 * - `en-XB`: English forced to display right to left, with the document in RTL, to check the layout
 *   before a real RTL language exists.
 *
 * Placeholders (`{{count}}`), `<Trans>` tags (`<0>`, `<kbd>`) and nested keys (`$t(...)`) are kept.
 */

const ACCENTS: Record<string, string> = {
  a: "å", b: "ƀ", c: "ç", d: "ð", e: "é", f: "ƒ", g: "ĝ", h: "ĥ", i: "î", j: "ĵ", k: "ķ", l: "ļ", m: "ɱ",
  n: "ñ", o: "ö", p: "þ", q: "ǫ", r: "ŕ", s: "š", t: "ţ", u: "û", v: "ṽ", w: "ŵ", x: "ẋ", y: "ý", z: "ž",
  A: "Å", B: "Ɓ", C: "Ç", D: "Ð", E: "É", F: "Ƒ", G: "Ĝ", H: "Ĥ", I: "Î", J: "Ĵ", K: "Ķ", L: "Ļ", M: "Ṁ",
  N: "Ñ", O: "Ö", P: "Þ", Q: "Ǫ", R: "Ŕ", S: "Š", T: "Ţ", U: "Û", V: "Ṽ", W: "Ŵ", X: "Ẋ", Y: "Ý", Z: "Ž",
};

const PROTECTED = /(\{\{[^}]*\}\}|<\/?[a-zA-Z0-9]+\s*\/?>|\$t\([^)]*\))/;

function mapText(value: string, transform: (text: string) => string): string {
  return value
    .split(PROTECTED)
    .map((part, index) => (index % 2 === 1 ? part : transform(part)))
    .join("");
}

function accent(value: string): string {
  const text = mapText(value, (part) => part.replace(/[a-zA-Z]/g, (char) => ACCENTS[char] ?? char));
  const padding = "·".repeat(Math.max(1, Math.round(value.length * 0.35)));
  return `[${text} ${padding}]`;
}

const RIGHT_TO_LEFT_OVERRIDE = "‮";
const POP_DIRECTIONAL_FORMATTING = "‬";

function fakeRtl(value: string): string {
  return mapText(value, (part) => (part.trim() ? `${RIGHT_TO_LEFT_OVERRIDE}${part}${POP_DIRECTIONAL_FORMATTING}` : part));
}

type Tree = { [key: string]: string | Tree };

function mapTree(tree: Tree, transform: (value: string) => string): Tree {
  const result: Tree = {};
  for (const [key, value] of Object.entries(tree)) {
    result[key] = typeof value === "string" ? transform(value) : mapTree(value, transform);
  }
  return result;
}

export function buildPseudoResources(code: PseudoLocale, english: Record<string, Tree>): Record<string, Tree> {
  const transform = code === "en-XA" ? accent : fakeRtl;
  const result: Record<string, Tree> = {};
  for (const [namespace, tree] of Object.entries(english)) {
    result[namespace] = mapTree(tree, transform);
  }
  return result;
}
