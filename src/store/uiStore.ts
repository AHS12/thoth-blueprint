import { useEffect, useRef } from "react";
import { create } from "zustand";

/**
 * Dialogs and views that live inside other components (the gallery, the editor menubar,
 * the canvas) and that the command palette can ask to open.
 */
export type UiRequest =
  | "gallery.createDiagram"
  | "gallery.importDiagram"
  | "gallery.loadSave"
  | "gallery.showDiagrams"
  | "gallery.showTrash"
  | "gallery.gridView"
  | "gallery.listView"
  | "gallery.sortByName"
  | "gallery.sortByModified"
  | "editor.createCheckpoint"
  | "editor.checkpointHistory"
  | "editor.checkpointSettings"
  | "editor.deleteDiagram"
  | "editor.convertDatabase"
  | "editor.reorganize"
  | "editor.draw"
  | "editor.erase"
  | "editor.renameDiagram";

interface UiState {
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  preferencesOpen: boolean;
  setPreferencesOpen: (open: boolean) => void;
  /** The "Open an example" picker, reachable from the gallery, the empty canvas and the palette. */
  examplesOpen: boolean;
  setExamplesOpen: (open: boolean) => void;
  /** The list of current announcements (Help menu). */
  announcementsOpen: boolean;
  setAnnouncementsOpen: (open: boolean) => void;
  /** The colour of theme-coloured ink on the canvas while an image is exported; null outside an export. */
  exportInk: string | null;
  setExportInk: (color: string | null) => void;
  /** The latest request; `token` changes on every call so the same request can repeat. */
  request: { id: UiRequest; token: number } | null;
  sendRequest: (id: UiRequest) => void;
}

/**
 * Transient UI state shared across components. Not persisted: nothing here reaches IndexedDB.
 */
export const useUiStore = create<UiState>((set) => ({
  paletteOpen: false,
  setPaletteOpen: (open) => set({ paletteOpen: open }),
  preferencesOpen: false,
  setPreferencesOpen: (open) => set({ preferencesOpen: open }),
  examplesOpen: false,
  setExamplesOpen: (open) => set({ examplesOpen: open }),
  announcementsOpen: false,
  setAnnouncementsOpen: (open) => set({ announcementsOpen: open }),
  exportInk: null,
  setExportInk: (color) => set({ exportInk: color }),
  request: null,
  sendRequest: (id) => set((state) => ({ request: { id, token: (state.request?.token ?? 0) + 1 } })),
}));

/**
 * Runs `handler` whenever another component sends one of `ids`. Requests sent before the
 * component mounted are ignored, so opening a view never replays an old request.
 */
export function useUiRequest(ids: readonly UiRequest[], handler: (id: UiRequest) => void): void {
  const request = useUiStore((state) => state.request);
  const seen = useRef(request?.token ?? 0);
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const key = ids.join("|");
  useEffect(() => {
    if (!request || request.token === seen.current) return;
    seen.current = request.token;
    if (key.split("|").includes(request.id)) handlerRef.current(request.id);
  }, [request, key]);
}
