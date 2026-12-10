import { type Viewport } from "thoth-flow";

/**
 * A usable saved viewport: finite x and y and a finite, positive zoom. A viewport that went
 * through JSON with a non-numeric value comes back with `null`s, which the canvas would read as
 * zoom 0.01 (fully zoomed out) or as no position at all.
 */
export function isUsableViewport(value: unknown): value is Viewport {
  if (!value || typeof value !== "object") return false;
  const { x, y, zoom } = value as Record<string, unknown>;
  return (
    typeof x === "number" && Number.isFinite(x) &&
    typeof y === "number" && Number.isFinite(y) &&
    typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0
  );
}

/** The viewport if it is usable, else `undefined` so the canvas fits the diagram instead. */
export function usableViewport(value: unknown): Viewport | undefined {
  return isUsableViewport(value) ? { x: value.x, y: value.y, zoom: value.zoom } : undefined;
}

/**
 * A stored viewport that is deliberately not usable, so the canvas fits the whole diagram the first
 * time it opens (the first real pan or zoom then replaces it). Used for diagrams created for the user,
 * such as examples, that have no meaningful saved position yet.
 */
export const FIT_ON_OPEN_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 0 };
