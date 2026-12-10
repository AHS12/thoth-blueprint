import { Bot, Code2, Database, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";

/** What sets the app apart, for people who haven't made a diagram yet. */
export const FEATURES = [
  {
    icon: Database,
    titleKey: "features.databases.title",
    descriptionKey: "features.databases.description",
  },
  {
    icon: Code2,
    titleKey: "features.codegen.title",
    descriptionKey: "features.codegen.description",
  },
  {
    icon: Bot,
    titleKey: "features.ai.title",
    descriptionKey: "features.ai.description",
  },
  {
    icon: ShieldCheck,
    titleKey: "features.private.title",
    descriptionKey: "features.private.description",
  },
] as const;

export const Features = () => {
  const { t } = useTranslation("help");
  return (
  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
    {FEATURES.map(({ icon: Icon, titleKey, descriptionKey }) => (
      <div key={titleKey} className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-card/30 p-3 text-start">
        <div className="shrink-0 rounded-full bg-muted p-1.5">
          <Icon className="h-4 w-4 text-primary" aria-hidden />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{t(titleKey)}</h3>
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{t(descriptionKey)}</p>
        </div>
      </div>
    ))}
  </div>
  );
};
