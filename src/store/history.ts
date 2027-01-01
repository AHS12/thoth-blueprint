import { i18n } from "@/i18n";
import { type Diagram } from "@/lib/types";
import { showInfo } from "@/utils/toast";
import { create } from "zustand";
import { type useStore as UseStore } from "./store";

/**
 * Undo / redo for the open diagram.
 *
 * Every store update that changes a diagram's content (tables, relationships,
 * notes, zones, drawings) is recorded, wherever it comes from: canvas, sidebar, DBML,
 * AI patches, paste, reorganize. Changes arriving within BURST_MS of each other
 * are one step, so a drag or a run of typing undoes in one go. Selection,
 * viewport and lock changes aren't steps, and undo keeps the current viewport
 * and lock state. History lives in memory per diagram and is lost on reload;
 * checkpoints are the long-term safety net.
 */

interface Snapshot {
  nodes: Diagram["data"]["nodes"];
  edges: Diagram["data"]["edges"];
  notes: Diagram["data"]["notes"] | undefined;
  zones: Diagram["data"]["zones"] | undefined;
  drawings: Diagram["data"]["drawings"] | undefined;
}

const LIMIT = 100;
const BURST_MS = 500;

interface Stacks {
  past: Snapshot[];
  future: Snapshot[];
}

interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

/** Whether Undo / Redo have anything to do for the open diagram, for menus and buttons. */
export const useHistory = create<HistoryState>(() => ({ canUndo: false, canRedo: false }));

const stacks = new Map<number, Stacks>();
let pending: { diagramId: number; before: Snapshot; timer: ReturnType<typeof setTimeout> } | null = null;
let applying = false;
let store: typeof UseStore | null = null;

const snapshotOf = (diagram: Diagram): Snapshot => ({
  nodes: diagram.data.nodes,
  edges: diagram.data.edges,
  notes: diagram.data.notes,
  zones: diagram.data.zones,
  drawings: diagram.data.drawings,
});

const sameRefs = (a: Snapshot, b: Snapshot) =>
  a.nodes === b.nodes && a.edges === b.edges && a.notes === b.notes && a.zones === b.zones && a.drawings === b.drawings;

type AnyNode = { id: string; position?: { x: number; y: number }; data?: unknown; [key: string]: unknown };

/** Fields the canvas changes without the diagram's content changing. */
const VOLATILE = new Set(["selected", "dragging", "measured", "width", "height", "resizing"]);

function nodeContentEqual(a: AnyNode, b: AnyNode): boolean {
  if (a === b) return true;
  if (a.id !== b.id || a.data !== b.data) return false;
  if (a.position?.x !== b.position?.x || a.position?.y !== b.position?.y) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (VOLATILE.has(key) || key === "position" || key === "data") continue;
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function listContentEqual(a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean {
  if (a === b) return true;
  const left = (a ?? []) as AnyNode[];
  const right = (b ?? []) as AnyNode[];
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    const x = left[i];
    const y = right[i];
    if (!x || !y || !nodeContentEqual(x, y)) return false;
  }
  return true;
}

/** False when the only differences are selection or other canvas state. */
function contentChanged(a: Snapshot, b: Snapshot): boolean {
  return !(
    listContentEqual(a.nodes, b.nodes) &&
    listContentEqual(a.edges, b.edges) &&
    listContentEqual(a.notes, b.notes) &&
    listContentEqual(a.zones, b.zones) &&
    listContentEqual(a.drawings, b.drawings)
  );
}

function stacksFor(diagramId: number): Stacks {
  let entry = stacks.get(diagramId);
  if (!entry) {
    entry = { past: [], future: [] };
    stacks.set(diagramId, entry);
  }
  return entry;
}

function currentDiagram(): Diagram | undefined {
  if (!store) return undefined;
  const { diagramsMap, selectedDiagramId } = store.getState();
  return selectedDiagramId === null ? undefined : diagramsMap.get(selectedDiagramId);
}

function publish(): void {
  const diagram = currentDiagram();
  const entry = diagram?.id !== undefined ? stacks.get(diagram.id) : undefined;
  const canUndo = !!entry?.past.length || (!!pending && pending.diagramId === diagram?.id);
  const canRedo = !!entry?.future.length;
  const state = useHistory.getState();
  if (state.canUndo !== canUndo || state.canRedo !== canRedo) useHistory.setState({ canUndo, canRedo });
}

/** Closes the current burst of changes into one undo step. */
function flush(): void {
  if (!pending) return;
  const { diagramId, before, timer } = pending;
  clearTimeout(timer);
  pending = null;
  const diagram = store?.getState().diagramsMap.get(diagramId);
  if (diagram && contentChanged(before, snapshotOf(diagram))) {
    const entry = stacksFor(diagramId);
    entry.past.push(before);
    if (entry.past.length > LIMIT) entry.past.shift();
    entry.future = [];
  }
  publish();
}

function apply(snapshot: Snapshot): void {
  if (!store) return;
  applying = true;
  try {
    store.getState().updateCurrentDiagramData({
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      notes: snapshot.notes ?? [],
      zones: snapshot.zones ?? [],
      drawings: snapshot.drawings ?? [],
    });
  } finally {
    applying = false;
  }
}

function step(direction: "undo" | "redo"): boolean {
  flush();
  const diagram = currentDiagram();
  if (!diagram || diagram.id === undefined) return false;
  if (diagram.data.isLocked) {
    showInfo(direction === "undo" ? i18n.t("editor:history.unlockToUndo") : i18n.t("editor:history.unlockToRedo"));
    return false;
  }
  const entry = stacksFor(diagram.id);
  const from = direction === "undo" ? entry.past : entry.future;
  const to = direction === "undo" ? entry.future : entry.past;
  const target = from.pop();
  if (!target) {
    publish();
    return false;
  }
  to.push(snapshotOf(diagram));
  apply(target);
  publish();
  return true;
}

export const undo = (): boolean => step("undo");
export const redo = (): boolean => step("redo");

/** Forgets a diagram's history, e.g. after restoring a checkpoint. */
export function clearHistory(diagramId: number): void {
  if (pending?.diagramId === diagramId) {
    clearTimeout(pending.timer);
    pending = null;
  }
  stacks.delete(diagramId);
  publish();
}

/** Starts recording. Called once, by the store module, after the store exists. */
export function installHistory(target: typeof UseStore): void {
  store = target;
  target.subscribe(
    (state) => (state.selectedDiagramId === null ? undefined : state.diagramsMap.get(state.selectedDiagramId)),
    (diagram, previous) => {
      if (applying) return;
      if (diagram?.id !== previous?.id) {
        // Opening another diagram ends the burst; its own history starts where it left off.
        flush();
        publish();
        return;
      }
      if (!diagram || !previous || diagram.id === undefined) return;
      const before = snapshotOf(previous);
      if (sameRefs(before, snapshotOf(diagram))) return; // viewport, lock or name only
      if (pending && pending.diagramId !== diagram.id) flush();
      if (!pending) pending = { diagramId: diagram.id, before, timer: setTimeout(flush, BURST_MS) };
      else {
        clearTimeout(pending.timer);
        pending.timer = setTimeout(flush, BURST_MS);
      }
      publish();
    },
  );
}
