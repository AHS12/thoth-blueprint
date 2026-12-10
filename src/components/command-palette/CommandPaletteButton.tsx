import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SHORTCUTS, shortcutKeys, shortcutLabel } from "@/lib/commands/shortcuts";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/store/uiStore";
import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";

interface CommandPaletteButtonProps {
  /** Icon only, for the editor header next to the menubar. */
  compact?: boolean;
  className?: string;
}

/** Opens the command palette: the way in on touch devices, and a reminder of Ctrl/⌘ + K. */
export function CommandPaletteButton({ compact = false, className }: CommandPaletteButtonProps) {
  const setOpen = useUiStore((state) => state.setPaletteOpen);
  const { t } = useTranslation("commands");
  const label = t("button.label", { shortcut: shortcutLabel("app.commandPalette") });

  if (compact) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={cn("h-7 w-7 shrink-0", className)}
            aria-label={label}
            aria-keyshortcuts="Control+K Meta+K"
            onClick={() => setOpen(true)}
            data-tour="command-palette"
          >
            <Search className="h-4 w-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
    );
  }

  return (
    <Button
      variant="outline"
      className={cn("gap-2 text-muted-foreground", className)}
      aria-label={label}
      aria-keyshortcuts="Control+K Meta+K"
      onClick={() => setOpen(true)}
      data-tour="command-palette"
    >
      <Search className="h-4 w-4" />
      <span className="hidden xl:inline">{t("button.search")}</span>
      <span className="hidden items-center gap-0.5 xl:flex">
        {shortcutKeys(SHORTCUTS["app.commandPalette"]).map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </span>
    </Button>
  );
}
