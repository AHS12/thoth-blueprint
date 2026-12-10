import { useTranslation } from "react-i18next";
import {
  formatDate,
  formatDayHeading,
  formatList,
  formatNumber,
  formatRelativeTime,
} from "./format";
import { localeDir } from "./locales";

const FORMAT = { formatDate, formatDayHeading, formatList, formatNumber, formatRelativeTime } as const;

/** The formatting helpers, re-rendering the caller when the language changes. */
export function useFormat(): typeof FORMAT {
  useTranslation();
  return FORMAT;
}

/** "ltr" or "rtl" for the current interface language. */
export function useLocaleDirection(): "ltr" | "rtl" {
  const { i18n } = useTranslation();
  return localeDir(i18n.language);
}
