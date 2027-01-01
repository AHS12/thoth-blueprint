import { type AppDrawingNode, type Diagram } from "./types";
import { i18n } from "@/i18n";

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Hand-drawn lines from a file. One the canvas could not draw is left out. */
function usableDrawings(value: unknown): AppDrawingNode[] {
  if (!Array.isArray(value)) return [];
  return (value as AppDrawingNode[]).filter((drawing) => {
    const data = drawing?.data;
    return (
      typeof drawing?.id === "string" &&
      drawing.type === "drawing" &&
      isNumber(drawing.position?.x) &&
      isNumber(drawing.position?.y) &&
      typeof data?.color === "string" &&
      isNumber(data.width) &&
      isNumber(data.opacity) &&
      Array.isArray(data.size) &&
      data.size.length === 2 &&
      data.size.every((side) => isNumber(side) && side > 0) &&
      Array.isArray(data.points) &&
      data.points.length > 0 &&
      data.points.every((point) => Array.isArray(point) && point.length >= 2 && point.every(isNumber))
    );
  });
}

export function importFromJson(json: string): Diagram["data"] {
  try {
    const data = JSON.parse(json);
    if (
      data &&
      Array.isArray(data.nodes) &&
      Array.isArray(data.edges) &&
      data.viewport
    ) {
      return {
        nodes: data.nodes,
        edges: data.edges,
        notes: data.notes ?? [],
        zones: data.zones ?? [],
        drawings: usableDrawings(data.drawings),
        viewport: data.viewport,
        isLocked: data.isLocked ?? false,
      };
    }
    throw new Error(i18n.t("io:sourceErrors.invalidDiagramJson"));
  } catch (e) {
    console.log(e)
    throw new Error(
      "Failed to parse JSON file. Please ensure it's a valid export from this application."
    );
  }
}