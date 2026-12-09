import { CtrlKey } from "@/lib/constants";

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

/** The Shortcuts dialog, grouped. Generic titles: the palette shows the dialect's wording. */
export const SHORTCUT_SECTIONS: readonly { title: string; items: readonly { id: ShortcutId; title: string }[] }[] = [
  {
    title: "General",
    items: [
      { id: "app.commandPalette", title: "Command palette" },
      { id: "app.commandPaletteAlt", title: "Command palette (alternative)" },
      { id: "help.shortcuts", title: "Keyboard shortcuts" },
      { id: "app.preferences", title: "Preferences" },
      { id: "ai.open", title: "Schema assistant" },
    ],
  },
  {
    title: "Editing",
    items: [
      { id: "create.table", title: "Add table / collection" },
      { id: "edit.copy", title: "Copy selection" },
      { id: "edit.paste", title: "Paste" },
      { id: "edit.undo", title: "Undo" },
      { id: "edit.redo", title: "Redo" },
      { id: "edit.redoAlt", title: "Redo (alternative)" },
    ],
  },
  {
    title: "Diagram",
    items: [
      { id: "diagram.export", title: "Export diagram" },
      { id: "diagram.createCheckpoint", title: "Create checkpoint" },
      { id: "diagram.toggleLock", title: "Lock / unlock diagram" },
    ],
  },
  {
    title: "View",
    items: [
      { id: "view.toggleSidebar", title: "Toggle sidebar" },
      { id: "view.toggleMinimap", title: "Toggle minimap" },
      { id: "view.zoomIn", title: "Zoom in" },
      { id: "view.zoomOut", title: "Zoom out" },
      { id: "view.fit", title: "Fit view" },
    ],
  },
];

/** Canvas gestures handled by the canvas itself; listed so the Shortcuts dialog can show them. */
export const CANVAS_GESTURES: readonly { title: string; keys: readonly string[] }[] = [
  { title: "Select multiple", keys: [CtrlKey, "Click"] },
  { title: "Pan the canvas (hold)", keys: ["Space"] },
  { title: "Delete the selection", keys: ["Delete"] },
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
