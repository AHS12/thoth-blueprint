import { Button } from "@/components/ui/button";
import { exportDbToJson } from "@/lib/backup";
import { bugReportUrl } from "@/lib/reportIssue";
import { AlertTriangle, Bug, Download, RotateCcw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { withTranslation, type WithTranslation } from "react-i18next";

interface ErrorBoundaryProps extends WithTranslation<["help", "common"]> {
  children: ReactNode;
  /** "page" replaces the whole screen; "panel" fills only its container (the canvas). */
  variant?: "page" | "panel";
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches render errors so a crash shows a way out (reload, back up, report) instead of a blank page.
 * Backing up uses the diagrams already loaded in the store, so it works when a view crashed.
 */
class ErrorBoundaryInner extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Unhandled render error:", error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { t } = this.props;
    const isPanel = this.props.variant === "panel";

    return (
      <div
        role="alert"
        className={
          isPanel
            ? "flex h-full w-full items-center justify-center bg-background p-4"
            : "flex min-h-screen w-full items-center justify-center bg-background p-4"
        }
      >
        <div className="w-full max-w-md rounded-lg border bg-card p-6 text-center shadow-sm">
          <AlertTriangle className="mx-auto h-8 w-8 text-amber-500" />
          <h1 className="mt-3 text-lg font-semibold">{t("help:errorBoundary.title")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {isPanel
              ? t("help:errorBoundary.panelBody")
              : t("help:errorBoundary.pageBody")}
          </p>
          <p className="mt-3 break-words rounded bg-muted px-2 py-1 text-start font-mono text-xs text-muted-foreground" dir="ltr">
            {error.message || String(error)}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button size="sm" onClick={() => window.location.reload()}>
              <RotateCcw className="me-1.5 h-4 w-4" /> {t("help:errorBoundary.reload")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => void exportDbToJson()}>
              <Download className="me-1.5 h-4 w-4" /> {t("help:errorBoundary.backUp")}
            </Button>
            <Button size="sm" variant="outline" asChild>
              <a href={bugReportUrl(error.message)} target="_blank" rel="noopener noreferrer">
                <Bug className="me-1.5 h-4 w-4" /> {t("help:errorBoundary.report")}
              </a>
            </Button>
          </div>
        </div>
      </div>
    );
  }
}

export const ErrorBoundary = withTranslation(["help", "common"])(ErrorBoundaryInner);
