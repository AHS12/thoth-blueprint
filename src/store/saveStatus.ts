import { create } from "zustand";

/**
 * Whether the editor's changes have reached IndexedDB. The debounced saves in
 * the main store report here; the sidebar header shows it.
 */
export type SaveStatus = "saved" | "saving" | "error";

interface SaveStatusState {
  status: SaveStatus;
  /** When the last save finished, for "Saved just now" style labels. */
  savedAt: number | null;
  set: (status: SaveStatus) => void;
}

export const useSaveStatus = create<SaveStatusState>((set) => ({
  status: "saved",
  savedAt: null,
  set: (status) => set(status === "saved" ? { status, savedAt: Date.now() } : { status }),
}));

export const markSaving = () => {
  if (useSaveStatus.getState().status !== "saving") useSaveStatus.getState().set("saving");
};
export const markSaved = () => useSaveStatus.getState().set("saved");
export const markSaveFailed = () => useSaveStatus.getState().set("error");

/** Bumped whenever checkpoints are added or pruned, so counts elsewhere refresh. */
export const useCheckpointsVersion = create<{ version: number }>(() => ({ version: 0 }));
export const markCheckpointsChanged = () => useCheckpointsVersion.setState((s) => ({ version: s.version + 1 }));
