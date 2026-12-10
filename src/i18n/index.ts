import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en, NAMESPACES } from "@/locales/en";
import { isolate } from "./bidi";
import { formatNumber, loadFormatLocale } from "./format";
import { buildPseudoResources } from "./pseudo";
import {
  DEFAULT_LOCALE,
  LOCALES,
  PSEUDO_LOCALES,
  isPseudoLocale,
  localeDir,
  type Locale,
  type RealLocale,
} from "./locales";

/**
 * Interface translation. `initI18n()` runs before the first render (main.tsx), so the first paint
 * is already in the chosen language and direction. Outside React, call `i18n.t("ns:key")`.
 *
 * The choice is kept in localStorage, not in the Dexie settings: those load asynchronously, which
 * would paint English left-to-right first and then flip.
 */

const STORAGE_KEY = "thoth.locale";

/** Every non-English translation file, each its own lazily loaded chunk (precached by the PWA). */
const translationFiles = import.meta.glob<Record<string, unknown>>(
  ["../locales/*/*.json", "!../locales/en/**"],
  { import: "default" },
);

function filesFor(code: string): Array<[namespace: string, load: () => Promise<Record<string, unknown>>]> {
  const prefix = `../locales/${code}/`;
  return Object.entries(translationFiles)
    .filter(([path]) => path.startsWith(prefix))
    .map(([path, load]) => [path.slice(prefix.length, -".json".length), load]);
}

/** Languages with translation files, English first, then the development pseudo-locales. */
export function availableLocales(): Locale[] {
  const real = (Object.keys(LOCALES) as RealLocale[]).filter((code) => code === DEFAULT_LOCALE || filesFor(code).length > 0);
  const pseudo = import.meta.env.DEV ? (Object.keys(PSEUDO_LOCALES) as Locale[]) : [];
  return [...real, ...pseudo];
}

function isAvailable(code: string | null | undefined): code is Locale {
  return !!code && (availableLocales() as string[]).includes(code);
}

/** The first browser language we have a translation for, else English. */
export function browserLocale(): Locale {
  const languages = typeof navigator === "undefined" ? [] : navigator.languages ?? [navigator.language];
  for (const language of languages) {
    const base = language.toLowerCase().split("-")[0];
    if (isAvailable(base)) return base;
  }
  return DEFAULT_LOCALE;
}

function storedLocale(): Locale | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isAvailable(value) ? value : null;
  } catch {
    return null;
  }
}

/** What the user picked, or "auto" to follow the browser language. */
export function languagePreference(): Locale | "auto" {
  return storedLocale() ?? "auto";
}

const loaded = new Set<string>([DEFAULT_LOCALE]);

async function loadResources(code: Locale): Promise<void> {
  if (loaded.has(code)) return;
  if (isPseudoLocale(code)) {
    const resources = buildPseudoResources(code, en as never);
    for (const [namespace, tree] of Object.entries(resources)) {
      i18n.addResourceBundle(code, namespace, tree, true, true);
    }
  } else {
    await Promise.all(
      filesFor(code).map(async ([namespace, load]) => {
        i18n.addResourceBundle(code, namespace, await load(), true, true);
      }),
    );
  }
  loaded.add(code);
}

function applyDocumentLocale(code: Locale): void {
  const root = document.documentElement;
  root.lang = isPseudoLocale(code) ? DEFAULT_LOCALE : code;
  root.dir = localeDir(code);
  // The tab title follows the language; the static <title> and meta tags stay English for search
  // engines and link previews.
  document.title = i18n.t("common:documentTitle");
}

async function applyLocale(code: Locale): Promise<void> {
  try {
    await Promise.all([loadResources(code), loadFormatLocale(code)]);
  } catch (error) {
    // A language chunk that can't load (offline before it was ever cached) falls back to English.
    console.error(`Could not load the "${code}" translation`, error);
    if (code === DEFAULT_LOCALE) throw error;
    return applyLocale(DEFAULT_LOCALE);
  }
  await i18n.changeLanguage(code);
  applyDocumentLocale(code);
}

/** Switches the interface language at once, without a reload, and remembers the choice. */
export async function setLanguage(choice: Locale | "auto"): Promise<void> {
  try {
    if (choice === "auto") localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // Storage blocked (private mode): the language still changes for this visit.
  }
  await applyLocale(choice === "auto" ? browserLocale() : choice);
}

export async function initI18n(): Promise<void> {
  await i18n.use(initReactI18next).init({
    resources: { en },
    lng: DEFAULT_LOCALE,
    fallbackLng: DEFAULT_LOCALE,
    ns: NAMESPACES,
    defaultNS: "common",
    // React escapes text already.
    interpolation: { escapeValue: false },
    // An empty translation shows the English text, so a partly translated language still reads.
    returnEmptyString: false,
    react: { useSuspense: false },
  });
  i18n.services.formatter?.add("bdi", (value: unknown) => isolate(String(value)));
  // `{{count, number}}`: grouping in the interface language, digits always 0–9 (the built-in
  // formatter would write Bengali or Arabic-Indic digits).
  i18n.services.formatter?.add("number", (value: unknown) => formatNumber(Number(value)));

  await applyLocale(storedLocale() ?? browserLocale());

  // Following the browser: pick up a change to its language list.
  window.addEventListener("languagechange", () => {
    if (languagePreference() === "auto") void applyLocale(browserLocale());
  });
}

export { i18n };
