import { format, formatDistanceToNow, type Locale as DateFnsLocale } from "date-fns";
import { enUS } from "date-fns/locale/en-US";
import { formattingLocale, type RealLocale } from "./locales";

/**
 * Dates, relative times and numbers in the interface language. Digits always stay Latin (0–9):
 * `Intl` formatters are created with `-u-nu-latn`, and date-fns output (whose Bangla locale writes
 * Bengali digits) goes through `latinDigits`.
 *
 * In components, use `useFormat()` from `./hooks` so the text re-renders when the language changes.
 */

const DATE_LOCALES: Record<Exclude<RealLocale, "en">, () => Promise<DateFnsLocale>> = {
  bn: () => import("date-fns/locale/bn").then((module) => module.bn),
  de: () => import("date-fns/locale/de").then((module) => module.de),
  fr: () => import("date-fns/locale/fr").then((module) => module.fr),
  ar: () => import("date-fns/locale/ar").then((module) => module.ar),
  fa: () => import("date-fns/locale/fa-IR").then((module) => module.faIR),
};

let current: RealLocale = "en";
let dateLocale: DateFnsLocale = enUS;
let numberFormat = new Intl.NumberFormat("en-u-nu-latn");
let request = 0;

/** Loads the date-fns locale for a language and makes it, and the number format, current. */
export async function loadFormatLocale(code: string): Promise<void> {
  const locale = formattingLocale(code);
  const token = ++request;
  const loaded = locale === "en" ? enUS : await DATE_LOCALES[locale]();
  if (token !== request) return;
  current = locale;
  dateLocale = loaded;
  numberFormat = new Intl.NumberFormat(`${locale}-u-nu-latn`);
}

const NATIVE_DIGITS = /[٠-٩۰-۹০-৯]/g;

/** Replaces Arabic-Indic, Persian and Bengali digits with 0–9. */
export function latinDigits(text: string): string {
  return text.replace(NATIVE_DIGITS, (digit) => {
    const code = digit.charCodeAt(0);
    const zero = code >= 0x09e6 ? 0x09e6 : code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - zero);
  });
}

/** "3 days ago", "in 5 minutes". */
export function formatRelativeTime(date: Date | number): string {
  return latinDigits(formatDistanceToNow(date, { addSuffix: true, locale: dateLocale }));
}

/** A date-fns pattern in the current language. Prefer the localized tokens (`p`, `PP`, `PPpp`). */
export function formatDate(date: Date | number, pattern: string): string {
  return latinDigits(format(date, pattern, { locale: dateLocale }));
}

/** A full day heading: "Thursday, 10 December 2026" in English, the local long form elsewhere. */
export function formatDayHeading(date: Date | number): string {
  return formatDate(date, current === "en" ? "EEEE, d MMMM yyyy" : "PPPP");
}

/** 12,345 (grouping follows the language; digits stay Latin). */
export function formatNumber(value: number): string {
  return numberFormat.format(value);
}

/** "a, b and c" in the current language. */
export function formatList(items: readonly string[], type: "conjunction" | "disjunction" = "conjunction"): string {
  // English uses en-GB rules: "a, b and c", without the serial comma, as the rest of the app's text.
  const locale = current === "en" ? "en-GB" : current;
  return new Intl.ListFormat(`${locale}-u-nu-latn`, { style: "long", type }).format(items);
}

/** The date-fns locale, for the rare caller that needs date-fns directly. */
export function currentDateLocale(): DateFnsLocale {
  return dateLocale;
}
