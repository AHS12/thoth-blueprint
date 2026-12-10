#!/usr/bin/env node
/**
 * pnpm i18n:check — checks the translation files against the code and against English.
 *
 * Errors (exit code 1):
 *   - a key used in code (t("..."), i18n.t("..."), i18nKey="...", labelKey: "...") is missing from English
 *   - a translation has a key English doesn't have, or a plural form its language doesn't use
 *   - a translation's {{placeholders}} or <tags> differ from the English text
 *   - a file isn't valid JSON
 * Warnings:
 *   - English keys no code uses (dynamic keys can make this a false alarm)
 *   - keys or plural forms a translation is still missing (English is shown for those)
 *
 * Node only; no dependencies.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const localesDir = path.join(root, "src", "locales");
const srcDir = path.join(root, "src");
const SOURCE = "en";
const PLURAL_FORMS = ["zero", "one", "two", "few", "many", "other"];
const PLURAL_SUFFIX = new RegExp(`_(${PLURAL_FORMS.join("|")})$`);

const errors = [];
const warnings = [];
const rel = (file) => path.relative(root, file).split(path.sep).join("/");

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    errors.push(`${rel(file)}: not valid JSON (${error.message})`);
    return {};
  }
}

function flatten(tree, prefix = "", out = new Map()) {
  for (const [key, value] of Object.entries(tree)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") flatten(value, full, out);
    else out.set(full, String(value));
  }
  return out;
}

function loadLocale(code) {
  const dir = path.join(localesDir, code);
  const namespaces = new Map();
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json") || name.startsWith("_")) continue;
    namespaces.set(name.slice(0, -5), flatten(readJson(path.join(dir, name))));
  }
  return namespaces;
}

const localeCodes = readdirSync(localesDir).filter((name) => statSync(path.join(localesDir, name)).isDirectory());
const english = loadLocale(SOURCE);

/** Keys present in a namespace, plus the base name of every plural key. */
function keySet(flat) {
  const keys = new Set(flat.keys());
  for (const key of flat.keys()) if (PLURAL_SUFFIX.test(key)) keys.add(key.replace(PLURAL_SUFFIX, ""));
  return keys;
}

// ---- 1. Keys used in code exist in English
function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (full !== localesDir) walk(full, files);
    } else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts")) {
      files.push(full);
    }
  }
  return files;
}

const used = new Map([...english.keys()].map((ns) => [ns, new Set()]));
let dynamicKeys = 0;
const KEY_PATTERNS = [
  /\bt\(\s*(["'`])((?:(?!\1).)*)\1/g,
  /\bi18nKey=\{?\s*(["'`])((?:(?!\1).)*)\1/g,
  /\blabelKey:\s*(["'`])((?:(?!\1).)*)\1/g,
];

for (const file of walk(srcDir)) {
  // Comments are blanked (keeping line breaks, so line numbers stay right).
  const text = readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "))
    .replace(/(^|\s)\/\/.*$/gm, "$1");
  if (!/react-i18next|from "@\/i18n"/.test(text)) continue;
  const defaultNs = /useTranslation\(\s*\[?\s*["']([\w-]+)["']/.exec(text)?.[1] ?? "common";
  for (const pattern of KEY_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const raw = match[2];
      if (raw.includes("${")) {
        dynamicKeys += 1;
        continue;
      }
      const separator = raw.indexOf(":");
      const [ns, key] = separator > 0 && english.has(raw.slice(0, separator))
        ? [raw.slice(0, separator), raw.slice(separator + 1)]
        : [defaultNs, raw];
      const line = text.slice(0, match.index).split("\n").length;
      const flat = english.get(ns);
      if (!flat) {
        errors.push(`${rel(file)}:${line}: namespace "${ns}" has no src/locales/en/${ns}.json`);
        continue;
      }
      if (!keySet(flat).has(key)) errors.push(`${rel(file)}:${line}: "${ns}:${key}" is not in src/locales/en/${ns}.json`);
      used.get(ns).add(key);
    }
  }
}

// Keys reached indirectly (`labelKey` tables, `cond ? "a" : "b"`, `${prefix}.${id}` lookups) count as
// used when any source file mentions them as a string, or a template literal starts with their prefix.
// This only quiets the "not used" warning; missing keys above are still checked strictly.
const mentioned = new Set();
const prefixes = [];
for (const file of walk(srcDir)) {
  const text = readFileSync(file, "utf8");
  for (const match of text.matchAll(/(["'])([\w.:-]+)\1/g)) mentioned.add(match[2].replace(/^[\w-]+:/, ""));
  for (const match of text.matchAll(/`([\w.:-]+)\$\{/g)) {
    const prefix = match[1].replace(/^[\w-]+:/, "");
    if (prefix.includes(".")) prefixes.push(prefix);
  }
}

for (const [ns, flat] of english) {
  for (const key of flat.keys()) {
    const base = key.replace(PLURAL_SUFFIX, "");
    const isUsed =
      used.get(ns).has(key) || used.get(ns).has(base) || mentioned.has(key) || mentioned.has(base) ||
      prefixes.some((prefix) => key.startsWith(prefix));
    if (!isUsed) warnings.push(`en/${ns}.json: "${key}" is not used in code`);
  }
}

// ---- 2. Each translation against English
const tokens = (value) =>
  [...value.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}|<\/?([\w]+)\s*\/?>/g)].map((m) => m[1] ?? `<${m[2]}>`).sort().join(" ");

const completeness = [];
for (const code of localeCodes.filter((name) => name !== SOURCE)) {
  const translation = loadLocale(code);
  const forms = new Set(new Intl.PluralRules(code).resolvedOptions().pluralCategories);
  let required = 0;
  let present = 0;

  for (const ns of translation.keys()) {
    if (!english.has(ns)) errors.push(`${code}/${ns}.json: English has no "${ns}" namespace`);
  }

  for (const [ns, source] of english) {
    const target = translation.get(ns) ?? new Map();
    const pluralBases = new Set([...source.keys()].filter((k) => PLURAL_SUFFIX.test(k)).map((k) => k.replace(PLURAL_SUFFIX, "")));

    // What this language needs: plain keys as they are, plural keys in its own forms.
    const needed = new Map();
    for (const [key, value] of source) {
      if (PLURAL_SUFFIX.test(key)) continue;
      needed.set(key, value);
    }
    for (const base of pluralBases) {
      const reference = source.get(`${base}_other`) ?? "";
      for (const form of forms) needed.set(`${base}_${form}`, reference);
    }

    for (const [key, reference] of needed) {
      required += 1;
      const value = target.get(key);
      if (value === undefined || value === "") {
        warnings.push(`${code}/${ns}.json: missing "${key}"`);
        continue;
      }
      present += 1;
      // A singular form may leave out {{count}} ("one table"), so compare without it there.
      const strip = (list) => (key.endsWith("_one") || key.endsWith("_zero") || key.endsWith("_two") ? list.replace(/\bcount\b ?/g, "").trim() : list);
      if (strip(tokens(value)) !== strip(tokens(reference))) {
        errors.push(`${code}/${ns}.json: "${key}" has placeholders/tags [${tokens(value)}], English has [${tokens(reference)}]`);
      }
    }
    for (const key of target.keys()) {
      if (needed.has(key)) continue;
      const base = key.replace(PLURAL_SUFFIX, "");
      errors.push(
        pluralBases.has(base)
          ? `${code}/${ns}.json: "${key}" is a plural form ${code} doesn't use (it uses: ${[...forms].join(", ")})`
          : `${code}/${ns}.json: "${key}" is not in English`,
      );
    }
  }
  completeness.push(`${code}: ${required ? Math.floor((present / required) * 100) : 100}% (${present}/${required})`);
}

// ---- 3. Right-to-left: components use logical classes (ms-/me-, ps-/pe-, start-/end-, text-start...)
// so the layout mirrors for Arabic and Persian. The canvas stays left-to-right, and centring
// (left-1/2 with -translate-x-1/2) is symmetric, so both are allowed.
const PHYSICAL = new RegExp(
  String.raw`(?<=[\s"'\x60:])(-?(?:ml|mr|pl|pr)-(?:\d|auto|px|\[)[^\s"'\x60]*|-?(?:left|right)-(?!1/2\b|\[50%\])(?:\d|auto|px|full|\[)[^\s"'\x60]*|text-(?:left|right)|border-[lr](?:-\d+)?|rounded-(?:[lr]|tl|tr|bl|br)(?:-[a-z0-9]+)?)(?=[\s"'\x60]|$)`,
  "gm",
);
const RTL_EXEMPT = new Set(["src/components/gpu/GpuDiagramCanvas.tsx"]);
const componentsDir = path.join(srcDir, "components");
for (const file of [...walk(componentsDir), ...walk(path.join(srcDir, "pages"))]) {
  if (RTL_EXEMPT.has(rel(file)) || rel(file).includes("/icons/")) continue;
  const text = readFileSync(file, "utf8");
  for (const match of text.matchAll(PHYSICAL)) {
    const line = text.slice(0, match.index).split("\n").length;
    errors.push(`${rel(file)}:${line}: "${match[1]}" is a left/right class; use the logical one (ms-/me-, ps-/pe-, start-/end-, text-start/end, border-s/e, rounded-s/e) so RTL mirrors`);
  }
}

// ---- Report
for (const warning of warnings) console.warn(`warning  ${warning}`);
for (const error of errors) console.error(`error    ${error}`);
const keyCount = [...english.values()].reduce((sum, flat) => sum + flat.size, 0);
console.log(`\nEnglish: ${keyCount} keys in ${english.size} namespace(s); ${dynamicKeys} dynamic key(s) in code not checked.`);
if (completeness.length) console.log(`Translations: ${completeness.join(", ")}`);
console.log(`${errors.length} error(s), ${warnings.length} warning(s).`);
process.exit(errors.length ? 1 : 0);
