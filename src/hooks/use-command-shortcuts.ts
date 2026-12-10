import { type AppCommand } from "@/components/command-palette/useAppCommands";
import { i18n } from "@/i18n";
import { matchesShortcut, SHORTCUTS } from "@/lib/commands/shortcuts";
import { useUiStore } from "@/store/uiStore";
import { showInfo } from "@/utils/toast";
import { useEffect, useRef } from "react";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/** A modal dialog (not the palette) is open: its own keys win. */
function isDialogOpen(): boolean {
  return document.querySelector('[role="dialog"][data-state="open"]:not([data-command-palette])') !== null
    || document.querySelector('[role="alertdialog"][data-state="open"]') !== null;
}

/**
 * The app's one keyboard handler. Ctrl/⌘+K (and Ctrl/⌘+Shift+P) toggle the command palette
 * from anywhere, even while typing; every other shortcut runs its command when focus is not in
 * a text field and no dialog is open. Canvas gestures (Delete, Space to pan) stay with the canvas.
 */
export function useCommandShortcuts(commands: readonly AppCommand[]): void {
  const commandsRef = useRef(commands);
  commandsRef.current = commands;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat && !event.key.match(/^[=+-]$/)) return;
      if (matchesShortcut(event, SHORTCUTS["app.commandPalette"]) || matchesShortcut(event, SHORTCUTS["app.commandPaletteAlt"])) {
        event.preventDefault();
        const { paletteOpen, setPaletteOpen } = useUiStore.getState();
        setPaletteOpen(!paletteOpen);
        return;
      }
      if (useUiStore.getState().paletteOpen || isTypingTarget(event.target) || isDialogOpen()) return;
      for (const command of commandsRef.current) {
        if (!command.shortcut || !matchesShortcut(event, SHORTCUTS[command.shortcut])) continue;
        event.preventDefault();
        if (command.disabledReason) {
          showInfo(i18n.t("commands:disabled.toast", { title: command.title, reason: command.disabledReason }));
          return;
        }
        command.run();
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
