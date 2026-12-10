import { useTranslation } from "react-i18next";

/** One-line identity at the top of the gallery once someone has diagrams. */
export const AppIntro = () => {
  const { t } = useTranslation("help");
  return (
    <div className="rounded-xl border border-border/70 bg-card/30 p-3 md:p-4">
      <div className="flex items-start gap-3 text-start sm:items-center">
        <img
          src="/ThothBlueprint-icon.svg"
          alt={t("intro.logoAlt")}
          className="mt-0.5 h-8 w-8 shrink-0 md:mt-0 md:h-10 md:w-10"
        />
        <div className="min-w-0">
          <h2 className="text-lg font-bold tracking-tight md:text-xl">ThothBlueprint</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground md:text-sm">
            {t("intro.description")}
          </p>
        </div>
      </div>
    </div>
  );
};
