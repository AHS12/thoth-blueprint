import { Button } from "@/components/ui/button";
import { shortcutLabel } from "@/lib/commands/shortcuts";
import { useUiStore } from "@/store/uiStore";
import { Bot, FileCode2, Plus, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";

/** Shown over an empty canvas: the first steps, instead of a blank grid. */
export function EmptyCanvasOverlay({
  entity,
  isLocked,
  onAddTable,
  onOpenDbml,
  onAskAi,
}: {
  /** "table" or "collection". */
  entity: string;
  isLocked: boolean;
  onAddTable: () => void;
  onOpenDbml?: (() => void) | undefined;
  onAskAi: () => void;
}) {
  const { t } = useTranslation("editor");
  const isCollection = entity === "collection";
  return (
    <div className="pointer-events-none absolute inset-0 z-[4] flex items-center justify-center p-4">
      <div className="pointer-events-auto max-w-sm rounded-lg border bg-background/95 p-5 text-center shadow-sm">
        <h2 className="text-base font-semibold">{t("emptyCanvas.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {isLocked
            ? t("emptyCanvas.locked")
            : isCollection
              ? t("emptyCanvas.descriptionCollection")
              : t("emptyCanvas.descriptionTable")}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <Button size="sm" onClick={onAddTable} disabled={isLocked}>
            <Plus className="mr-1.5 h-4 w-4" /> {isCollection ? t("emptyCanvas.addCollection") : t("emptyCanvas.addTable")}
          </Button>
          {onOpenDbml && (
            <Button size="sm" variant="outline" onClick={onOpenDbml} disabled={isLocked}>
              <FileCode2 className="mr-1.5 h-4 w-4" /> {t("emptyCanvas.writeDbml")}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onAskAi}>
            <Bot className="mr-1.5 h-4 w-4" /> {t("emptyCanvas.askAi")}
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {t("emptyCanvas.tip", { keys: shortcutLabel("app.commandPalette") })}
        </p>
        <button
          type="button"
          className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          onClick={() => useUiStore.getState().setExamplesOpen(true)}
        >
          <Sparkles className="h-3 w-3" aria-hidden /> {t("emptyCanvas.openExample")}
        </button>
      </div>
    </div>
  );
}
