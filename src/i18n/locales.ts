/**
 * The languages the interface can be shown in. A language appears in the picker once its folder
 * exists in `src/locales/<code>/`; English is the source and the fallback for every missing key.
 *
 * Digits stay Latin (0–9) in every language, and keyboard shortcuts, code, SQL, schema names and
 * product names stay English. Only interface text is translated.
 */
export const LOCALES = {
  en: { name: "English", nativeName: "English", dir: "ltr", reviewed: true },
  bn: { name: "Bangla", nativeName: "বাংলা", dir: "ltr", reviewed: false },
  de: { name: "German", nativeName: "Deutsch", dir: "ltr", reviewed: false },
  fr: { name: "French", nativeName: "Français", dir: "ltr", reviewed: false },
  ar: { name: "Arabic", nativeName: "العربية", dir: "rtl", reviewed: false },
  fa: { name: "Persian", nativeName: "فارسی", dir: "rtl", reviewed: false },
} as const satisfies Record<string, LocaleInfo>;

/**
 * Development-only test languages, generated from English at runtime and never shipped:
 * `en-XA` accents and pads every string, so text that was not moved into a translation file
 * stands out; `en-XB` is fake right-to-left, to check the layout before a real RTL language exists.
 */
export const PSEUDO_LOCALES = {
  "en-XA": { name: "Pseudo: accented", nativeName: "Ƥšéûðö (accented)", dir: "ltr", reviewed: true },
  "en-XB": { name: "Pseudo: right-to-left", nativeName: "Pseudo RTL", dir: "rtl", reviewed: true },
} as const satisfies Record<string, LocaleInfo>;

export interface LocaleInfo {
  /** English name, shown as secondary text in the picker. */
  name: string;
  /** The language's own name for itself, shown first in the picker. */
  nativeName: string;
  dir: "ltr" | "rtl";
  /**
   * Reviewed by a native speaker. Machine-drafted translations are listed as "Beta" in the picker
   * until someone fluent has checked them; set this to true in the PR that records that review.
   */
  reviewed: boolean;
}

export type RealLocale = keyof typeof LOCALES;
export type PseudoLocale = keyof typeof PSEUDO_LOCALES;
export type Locale = RealLocale | PseudoLocale;

export const DEFAULT_LOCALE: RealLocale = "en";

export function isPseudoLocale(code: string): code is PseudoLocale {
  return import.meta.env.DEV && code in PSEUDO_LOCALES;
}

export function localeInfo(code: string): LocaleInfo {
  if (isPseudoLocale(code)) return PSEUDO_LOCALES[code];
  return LOCALES[code as RealLocale] ?? LOCALES.en;
}

export function localeDir(code: string): "ltr" | "rtl" {
  return localeInfo(code).dir;
}

/**
 * The language that `Intl` and `date-fns` should format for. Pseudo-locales format as English.
 */
export function formattingLocale(code: string): RealLocale {
  if (isPseudoLocale(code)) return "en";
  return code in LOCALES ? (code as RealLocale) : "en";
}
