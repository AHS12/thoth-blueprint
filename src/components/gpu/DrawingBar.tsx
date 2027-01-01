import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Eraser, Pen, X } from "lucide-react";
import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";

export type DrawingTool = "pen" | "eraser";

/** "ink" is black on a light canvas and white on a dark one. */
const PEN_COLORS = [
  { value: "ink", key: "ink" },
  { value: "#ef4444", key: "red" },
  { value: "#f59e0b", key: "amber" },
  { value: "#22c55e", key: "green" },
  { value: "#3b82f6", key: "blue" },
  { value: "#a855f7", key: "purple" },
] as const;

const PEN_WIDTHS = [
  { value: 3, key: "thin", dot: 4 },
  { value: 6, key: "medium", dot: 8 },
  { value: 12, key: "thick", dot: 12 },
] as const;

interface DrawingBarProps {
  tool: DrawingTool;
  color: string;
  width: number;
  onToolChange: (tool: DrawingTool) => void;
  onColorChange: (color: string) => void;
  onWidthChange: (width: number) => void;
  onClose: () => void;
}

/** The drawing tools, shown over the canvas while drawing: pen or eraser, and the pen's colour and width. */
export function DrawingBar({ tool, color, width, onToolChange, onColorChange, onWidthChange, onClose }: DrawingBarProps) {
  const { t } = useTranslation("editor");
  const pen = (change: () => void) => () => {
    onToolChange("pen");
    change();
  };
  return (
    <div
      role="toolbar"
      aria-label={t("canvas.drawing.label")}
      className="absolute inset-x-0 top-3 z-[12] mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-center gap-1 rounded-md border bg-background p-1 shadow-md"
    >
      <BarButton label={t("canvas.drawing.pen")} pressed={tool === "pen"} onClick={() => onToolChange("pen")}>
        <Pen className="h-4 w-4" />
      </BarButton>
      <BarButton label={t("canvas.drawing.eraser")} pressed={tool === "eraser"} onClick={() => onToolChange("eraser")}>
        <Eraser className="h-4 w-4" />
      </BarButton>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      {PEN_COLORS.map((option) => (
        <BarButton
          key={option.value}
          label={t(`canvas.drawing.colors.${option.key}`)}
          pressed={tool === "pen" && color === option.value}
          onClick={pen(() => onColorChange(option.value))}
        >
          <span
            className={`h-4 w-4 rounded-full border border-black/10 dark:border-white/20 ${option.value === "ink" ? "bg-foreground" : ""}`}
            style={option.value === "ink" ? undefined : { backgroundColor: option.value }}
          />
        </BarButton>
      ))}
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      {PEN_WIDTHS.map((option) => (
        <BarButton
          key={option.value}
          label={t(`canvas.drawing.widths.${option.key}`)}
          pressed={tool === "pen" && width === option.value}
          onClick={pen(() => onWidthChange(option.value))}
        >
          <span className="rounded-full bg-foreground" style={{ width: option.dot, height: option.dot }} />
        </BarButton>
      ))}
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <BarButton label={t("canvas.drawing.done")} onClick={onClose}>
        <X className="h-4 w-4" />
      </BarButton>
    </div>
  );
}

function BarButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
          className={`flex h-8 w-8 items-center justify-center rounded hover:bg-accent ${pressed ? "bg-primary/15 ring-1 ring-inset ring-primary" : ""}`}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}
