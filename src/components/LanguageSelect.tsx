import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { availableLocales, browserLocale, languagePreference, setLanguage } from "@/i18n";
import { localeInfo, type Locale } from "@/i18n/locales";
import { useState, type ReactNode } from "react";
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
                <span className="ms-2 text-xs text-muted-foreground">
                  <bdi lang="en" dir="ltr">{info.name}</bdi>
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

type RadioGroupProps = { value: string; onValueChange: (value: string) => void; children: ReactNode };
type RadioItemProps = { value: string; children: ReactNode };

/**
 * The same choices as {@link LanguageSelect}, as radio items for a dropdown or menubar submenu.
 * The caller passes its menu's radio primitives, so the gallery and the editor share one list.
 */
export function LanguageRadioItems({
  Group,
  Item,
}: {
  Group: (props: RadioGroupProps) => ReactNode;
  Item: (props: RadioItemProps) => ReactNode;
}) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<Locale | "auto">(languagePreference);

  const change = (value: string) => {
    const next = value as Locale | "auto";
    setChoice(next);
    void setLanguage(next);
  };

  return (
    <Group value={choice} onValueChange={change}>
      <Item value="auto">
        {t("language.matchBrowserCurrent", { language: localeInfo(browserLocale()).nativeName })}
      </Item>
      {availableLocales().map((code) => {
        const info = localeInfo(code);
        return (
          <Item key={code} value={code}>
            <span>{info.nativeName}</span>
            {info.name !== info.nativeName && (
              // The margin sits on an outer span: on the left-to-right span itself, "start" would be its left
              // even in a right-to-left menu.
              <span className="ms-2 text-xs text-muted-foreground">
                <bdi lang="en" dir="ltr">{info.name}</bdi>
              </span>
            )}
            {!info.reviewed && (
              <span className="ms-2 rounded border px-1 text-[0.65rem] uppercase text-muted-foreground">
                {t("language.beta")}
              </span>
            )}
          </Item>
        );
      })}
    </Group>
  );
}
