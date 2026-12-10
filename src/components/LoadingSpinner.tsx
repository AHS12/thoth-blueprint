import { useTranslation } from "react-i18next";

/**
 * Full-screen loader for app start-up and lazy routes. Matches the "Opening
 * diagram" screen: the app icon, a short message and an indeterminate bar.
 */
export const LoadingSpinner = ({ message }: { message?: string }) => {
  const { t } = useTranslation();
  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-5 bg-background px-6 text-center"
      role="status"
      aria-live="polite"
    >
      <img src="/ThothBlueprint-icon.svg" alt="" className="h-14 w-14 rounded-xl shadow-sm ring-1 ring-border" />
      <div className="space-y-1">
        <p className="text-base font-semibold text-foreground">ThothBlueprint</p>
        <p className="text-sm text-muted-foreground">{message ?? t("status.loading")}</p>
      </div>
      <div className="h-1.5 w-56 max-w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full w-2/5 rounded-full bg-primary"
          style={{ animation: "indeterminate-progress 1.2s ease-in-out infinite", willChange: "transform" }}
        />
      </div>
    </div>
  );
};

/** A small in-place loader for panels and tabs that load on first use. */
export const PanelLoader = ({ message }: { message?: string }) => {
  const { t } = useTranslation();
  return (
  <div className="flex h-full min-h-24 w-full items-center justify-center gap-2 p-4 text-sm text-muted-foreground" role="status" aria-live="polite">
    <span className="h-4 w-4 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-muted-foreground" aria-hidden />
    {message ?? t("status.loading")}
  </div>
  );
};
