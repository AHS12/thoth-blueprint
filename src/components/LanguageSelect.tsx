import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { availableLocales, browserLocale, languagePreference, setLanguage } from "@/i18n";
import { localeInfo, type Locale } from "@/i18n/locales";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/**
 * The interface language picker. Each language is listed in its own name, with the English name
 * underneath, so someone stuck in a language they can't read can still find theirs.
 */
export function LanguageSelect({ id, className }: { id?: string; className?: string }) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<Locale | "auto">(languagePreference);

  const change = (value: string) => {
    const next = value as Locale | "auto";
    setChoice(next);
    void setLanguage(next);
  };

  return (
    <Select value={choice} onValueChange={change}>
      <SelectTrigger id={id} className={className} aria-label={t("language.label")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="auto">
          {t("language.matchBrowserCurrent", { language: localeInfo(browserLocale()).nativeName })}
        </SelectItem>
        {availableLocales().map((code) => {
          const info = localeInfo(code);
          return (
            <SelectItem key={code} value={code}>
              <span>{info.nativeName}</span>
              {info.name !== info.nativeName && (
                <span className="ms-2 text-xs text-muted-foreground" lang="en" dir="ltr">
                  {info.name}
                </span>
              )}
              {!info.reviewed && (
                <span className="ms-2 rounded border px-1 text-[0.65rem] uppercase text-muted-foreground">
                  {t("language.beta")}
                </span>
              )}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
