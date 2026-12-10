import { CtrlKey } from "@/lib/constants";
import type { ParseKeys } from "i18next";

/**
 * A keyboard shortcut. `key` is compared with `KeyboardEvent.key`, lower-cased.
 * `mod` is Ctrl on Windows and Linux, ⌘ on macOS.
 */
export interface Shortcut {
  key: string;
  /** Other keys that trigger the same shortcut (Ctrl + "+" and Ctrl + "="). */
  alsoKeys?: readonly string[];
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
}

/**
 * Every app shortcut, by command id. The palette, the key handler, the menubar hints
 * and the Shortcuts dialog all read from here.
 */
export const SHORTCUTS = {
  "app.commandPalette": { key: "k", mod: true },
  "app.commandPaletteAlt": { key: "p", mod: true, shift: true },
  "help.shortcuts": { key: "/", mod: true },
  "app.preferences": { key: ",", mod: true },
  "create.table": { key: "a", mod: true },
  "edit.undo": { key: "z", mod: true },
  "edit.redo": { key: "z", mod: true, shift: true },
  "edit.redoAlt": { key: "y", mod: true },
  "edit.copy": { key: "c", mod: true },
  "edit.paste": { key: "v", mod: true },
  "diagram.export": { key: "e", mod: true, shift: true },
  "diagram.createCheckpoint": { key: "s", mod: true },
  "diagram.toggleLock": { key: "l", mod: true, shift: true },
  "view.toggleSidebar": { key: "b", mod: true },
  "view.toggleMinimap": { key: "m", mod: true, shift: true },
  "view.zoomIn": { key: "=", alsoKeys: ["+"], mod: true },
  "view.zoomOut": { key: "-", mod: true },
  "view.fit": { key: "0", mod: true },
  "ai.open": { key: ".", mod: true },
} as const satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;

/** A key in the `commands` translation namespace; the Shortcuts dialog translates it when it renders. */
export type CommandsKey = ParseKeys<"commands">;

/** The Shortcuts dialog, grouped. Generic titles: the palette shows the dialect's wording. */
export const SHORTCUT_SECTIONS: readonly { labelKey: CommandsKey; items: readonly { id: ShortcutId; labelKey: CommandsKey }[] }[] = [
  {
    labelKey: "shortcuts.sections.general",
    items: [
      { id: "app.commandPalette", labelKey: "shortcuts.items.commandPalette" },
      { id: "app.commandPaletteAlt", labelKey: "shortcuts.items.commandPaletteAlt" },
      { id: "help.shortcuts", labelKey: "shortcuts.items.shortcuts" },
      { id: "app.preferences", labelKey: "shortcuts.items.preferences" },
      { id: "ai.open", labelKey: "shortcuts.items.assistant" },
    ],
  },
  {
    labelKey: "shortcuts.sections.editing",
    items: [
      { id: "create.table", labelKey: "shortcuts.items.addTable" },
      { id: "edit.copy", labelKey: "shortcuts.items.copy" },
      { id: "edit.paste", labelKey: "shortcuts.items.paste" },
      { id: "edit.undo", labelKey: "shortcuts.items.undo" },
      { id: "edit.redo", labelKey: "shortcuts.items.redo" },
      { id: "edit.redoAlt", labelKey: "shortcuts.items.redoAlt" },
    ],
  },
  {
    labelKey: "shortcuts.sections.diagram",
    items: [
      { id: "diagram.export", labelKey: "shortcuts.items.export" },
      { id: "diagram.createCheckpoint", labelKey: "shortcuts.items.createCheckpoint" },
      { id: "diagram.toggleLock", labelKey: "shortcuts.items.toggleLock" },
    ],
  },
  {
    labelKey: "shortcuts.sections.view",
    items: [
      { id: "view.toggleSidebar", labelKey: "shortcuts.items.toggleSidebar" },
      { id: "view.toggleMinimap", labelKey: "shortcuts.items.toggleMinimap" },
      { id: "view.zoomIn", labelKey: "shortcuts.items.zoomIn" },
      { id: "view.zoomOut", labelKey: "shortcuts.items.zoomOut" },
      { id: "view.fit", labelKey: "shortcuts.items.fit" },
    ],
  },
];

/** Canvas gestures handled by the canvas itself; listed so the Shortcuts dialog can show them. Key names stay English. */
export const CANVAS_GESTURES: readonly { labelKey: CommandsKey; keys: readonly string[] }[] = [
  { labelKey: "shortcuts.gestures.selectMultiple", keys: [CtrlKey, "Click"] },
  { labelKey: "shortcuts.gestures.pan", keys: ["Space"] },
  { labelKey: "shortcuts.gestures.delete", keys: ["Delete"] },
];

const isMac = typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");

export function matchesShortcut(event: KeyboardEvent, shortcut: Shortcut): boolean {
  const mod = event.ctrlKey || event.metaKey;
  if (Boolean(shortcut.mod) !== mod) return false;
  if (Boolean(shortcut.shift) !== event.shiftKey) {
    // "+" needs Shift on most layouts; accept it for keys that only differ by Shift.
    if (!(shortcut.alsoKeys?.includes(event.key) && event.shiftKey)) return false;
  }
  if (Boolean(shortcut.alt) !== event.altKey) return false;
  const key = event.key.toLowerCase();
  return key === shortcut.key || (shortcut.alsoKeys?.includes(event.key) ?? false);
}

/** The keys to show for a shortcut, one chip each: ["Ctrl", "Shift", "E"] or ["⌘", "⇧", "E"]. */
export function shortcutKeys(shortcut: Shortcut): string[] {
  const keys: string[] = [];
  if (shortcut.mod) keys.push(CtrlKey);
  if (shortcut.alt) keys.push(isMac ? "⌥" : "Alt");
  if (shortcut.shift) keys.push(isMac ? "⇧" : "Shift");
  keys.push(shortcut.key.length === 1 ? shortcut.key.toUpperCase() : shortcut.key);
  return keys;
}

/** A shortcut as one compact string, for menu hints and tooltips: "Ctrl+Shift+E" or "⌘⇧E". */
export function formatShortcut(shortcut: Shortcut): string {
  const keys = shortcutKeys(shortcut);
  return isMac ? keys.join("") : keys.join("+");
}

export function shortcutLabel(id: ShortcutId): string {
  return formatShortcut(SHORTCUTS[id]);
}
