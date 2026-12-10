import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { importJsonToDb } from "@/lib/backup";
import { cn } from "@/lib/utils";
import { showError } from "@/utils/toast";
import { AlertTriangle, FileArchive, Upload, X } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";

interface LoadProjectDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Splits "name.thot" so a long name can be shortened while the extension stays visible. */
function splitExtension(name: string): [string, string] {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
}

export function LoadProjectDialog({ isOpen, onOpenChange }: LoadProjectDialogProps) {
  const { t } = useTranslation(["gallery", "common"]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const pickFile = (selected: File | undefined) => {
    if (!selected) return;
    if (!selected.name.toLowerCase().endsWith(".thot")) {
      showError(t("restore.wrongFileType"));
      return;
    }
    setFile(selected);
  };

  const clearFile = () => {
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setIsDragging(false);
    pickFile(event.dataTransfer.files?.[0]);
  };

  const handleLoad = () => {
    if (!file) {
      showError(t("restore.noFile"));
      return;
    }
    setIsLoading(true);
    const reader = new FileReader();
    reader.onload = async (e) => {
      const content = e.target?.result as string;
      await importJsonToDb(content);
      setIsLoading(false);
      onOpenChange(false);
      clearFile();
    };
    reader.onerror = () => {
      setIsLoading(false);
      showError(t("restore.readFailed"));
    };
    reader.readAsText(file);
  };

  const [baseName, extension] = file ? splitExtension(file.name) : ["", ""];

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (isLoading) return;
        onOpenChange(open);
        if (!open) clearFile();
      }}
    >
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("restore.title")}</DialogTitle>
          <DialogDescription>{t("restore.description")}</DialogDescription>
        </DialogHeader>

        <input
          ref={fileInputRef}
          id="backup-file"
          type="file"
          accept=".thot"
          className="hidden"
          onChange={(event) => pickFile(event.target.files?.[0])}
        />

        {file ? (
          // The chosen file: a long name is shortened in the middle so the .thot extension stays visible.
          <div className="flex min-w-0 items-center gap-3 rounded-lg border bg-muted/40 p-3">
            <FileArchive className="h-8 w-8 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 text-sm font-medium" title={file.name}>
                <span className="truncate">{baseName}</span>
                <span className="shrink-0">{extension}</span>
              </p>
              <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()} disabled={isLoading}>
              {t("common:actions.change")}
            </Button>
            <button
              type="button"
              onClick={clearFile}
              disabled={isLoading}
              className="shrink-0 rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              aria-label={t("restore.removeFile")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={cn(
              "flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors",
              "hover:border-primary/60 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isDragging && "border-primary bg-accent",
            )}
          >
            <Upload className="h-6 w-6 text-muted-foreground" aria-hidden />
            <span className="text-sm font-medium">{t("restore.choose")}</span>
            <span className="text-xs text-muted-foreground">{t("restore.drop")}</span>
          </button>
        )}

        <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm" role="note">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden />
          <p>{t("restore.warning")}</p>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
            {t("common:actions.cancel")}
          </Button>
          <Button onClick={handleLoad} disabled={!file || isLoading}>
            {isLoading ? t("restore.restoring") : t("restore.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
