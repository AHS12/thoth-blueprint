import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useSaveStatus } from "@/store/saveStatus";
import { useStore } from "@/store/store";
import { useUiRequest } from "@/store/uiStore";
import { showError } from "@/utils/toast";
import { AlertTriangle, Check, Loader2, Lock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n";

/** The diagram name: click (or Enter / F2 when focused) to rename, Escape cancels. */
export function DiagramNameEditor({ id, name, className }: { id: number; name: string; className?: string }) {
  const { t } = useTranslation("editor");
  const renameDiagram = useStore((state) => state.renameDiagram);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const cancelled = useRef(false);
  useEffect(() => setDraft(name), [name]);
  useUiRequest(["editor.renameDiagram"], () => setEditing(true));

  const save = () => {
    if (cancelled.current) {
      cancelled.current = false;
      setEditing(false);
      return;
    }
    const next = draft.trim();
    setEditing(false);
    if (!next || next === name) {
      setDraft(name);
      return;
    }
    const taken = useStore.getState().diagrams.some((d) => d.id !== id && !d.deletedAt && d.name === next);
    if (taken) {
      showError(i18n.t("editor:header.nameTaken", { name: next }));
      setDraft(name);
      return;
    }
    renameDiagram(id, next);
  };

  if (editing) {
    return (
      <Input
        autoFocus
        value={draft}
        aria-label={t("header.nameLabel")}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={save}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            cancelled.current = true;
            e.currentTarget.blur();
          }
        }}
        className={cn("h-7 px-1.5 text-base font-semibold", className)}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      onKeyDown={(e) => e.key === "F2" && setEditing(true)}
      title={t("header.nameTitle", { name })}
      aria-label={t("header.nameButtonLabel", { name })}
      dir="auto"
      className={cn("block max-w-full truncate rounded-sm text-start hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
    >
      {name}
    </button>
  );
}

/** Shown while the diagram is locked, so disabled controls have an explanation and a way out. */
export function LockedChip({ onUnlock }: { onUnlock: () => void }) {
  const { t } = useTranslation("editor");
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 ps-2 pe-0.5 py-0.5 text-xs text-warning">
      <Lock className="h-3 w-3" aria-hidden />
      {t("header.locked")}
      <Button variant="ghost" size="sm" className="h-5 rounded-full px-1.5 text-xs text-foreground" onClick={onUnlock}>
        {t("header.unlock")}
      </Button>
    </span>
  );
}

/** "Saving…", "Saved" or "Couldn't save", from the store's debounced writes to IndexedDB. */
export function SaveStatusLabel({ className }: { className?: string }) {
  const { t } = useTranslation(["editor", "common"]);
  const status = useSaveStatus((state) => state.status);
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", status === "error" && "text-destructive", className)} role="status" aria-live="polite">
      {status === "saving" ? (
        <>
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> {t("common:status.saving")}
        </>
      ) : status === "error" ? (
        <>
          <AlertTriangle className="h-3 w-3" aria-hidden /> {t("header.saveFailed")}
        </>
      ) : (
        <>
          <Check className="h-3 w-3" aria-hidden /> {t("header.savedOnDevice")}
        </>
      )}
    </span>
  );
}
