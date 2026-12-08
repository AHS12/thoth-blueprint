import { getColumnId } from "@/lib/utils";
import { type AppEdge, type AppNode, type Column, type EdgeLabelMode } from "@/lib/types";

/** Below this zoom edge labels are too small to read, so they are left out. */
export const EDGE_LABEL_MIN_ZOOM = 0.6;

/** Dotted path of a field, with `[]` after arrays: `comments[].author`. */
function documentPath(columns: readonly Column[], columnId: string): string {
  const byId = new Map(columns.map((column) => [column.id, column]));
  const parts: string[] = [];
  let current = byId.get(columnId);
  for (let guard = 0; current && guard <= columns.length; guard++) {
    const parent = current.parentId ? byId.get(current.parentId) : undefined;
    parts.unshift(parent?.type === "Array" ? `[].${current.name}` : current.name);
    current = parent;
  }
  return parts.join(".").replace(/\.\[\]\./g, "[].");
}

/** Column names for an edge end: ids or names in `columns`, else the handle's column. */
function columnNames(node: AppNode | undefined, columns: readonly string[] | undefined, handle: string | null | undefined): string[] {
  if (!node) return [];
  const all = node.data.columns ?? [];
  const named = (key: string) => all.find((column) => column.id === key)?.name ?? all.find((column) => column.name === key)?.name ?? key;
  if (columns && columns.length > 0) return columns.map(named);
  const id = handle ? getColumnId(handle) : "";
  return id ? [named(id)] : [];
}

const joined = (names: readonly string[]) => (names.length > 1 ? `(${names.join(", ")})` : names[0] ?? "");

/**
 * The detail an edge label shows after its cardinality, or undefined for the cardinality alone.
 * A custom label wins in every visible mode. MongoDB references, which have no constraint,
 * show the owning field's path in the name and columns modes.
 */
export function edgeLabelDetail(edge: AppEdge, nodesById: ReadonlyMap<string, AppNode>, mode: EdgeLabelMode): string | undefined {
  if (mode === "off") return undefined;
  const custom = edge.data?.label?.trim();
  if (custom) return custom;
  if (mode === "cardinality") return undefined;
  const source = nodesById.get(edge.source);
  if (edge.data?.kind === "reference") {
    const columnId = edge.data.sourceColumns?.[0] ?? (edge.sourceHandle ? getColumnId(edge.sourceHandle) : "");
    return source && columnId ? documentPath(source.data.columns ?? [], columnId) : undefined;
  }
  if (mode === "name") {
    const name = edge.data?.constraintName?.trim();
    if (!name) return undefined;
    return edge.data?.onDelete?.toUpperCase() === "CASCADE" ? `${name} · cascade` : name;
  }
  const from = joined(columnNames(source, edge.data?.sourceColumns, edge.sourceHandle));
  const to = joined(columnNames(nodesById.get(edge.target), edge.data?.targetColumns, edge.targetHandle));
  return from && to ? `${from} → ${to}` : undefined;
}
