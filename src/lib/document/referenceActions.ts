import { getDialect } from "@/lib/dialects";
import { withoutRoute } from "@/lib/edgeBends";
import { isNodeInLockedZone } from "@/lib/utils";
import { type AppNode, type Column, type Diagram, type FieldReference } from "@/lib/types";
import { i18n } from "@/i18n";
import { useStore } from "@/store/store";
import { showError, showSuccess } from "@/utils/toast";
import { deriveReferenceEdges, isReferenceEdgeId } from "./references";
import { embedReference, extractToCollection } from "./transforms";

/**
 * Store mutations for document references (MongoDB, Firestore). Every path that sets, clears or
 * bends a reference (sidebar picker, canvas menu, inspector, Delete key,
 * suggestions) goes through here, so lock checks live in one place.
 */

function activeDiagram(): Diagram | undefined {
  const { diagramsMap, selectedDiagramId } = useStore.getState();
  return selectedDiagramId === null ? undefined : diagramsMap.get(selectedDiagramId);
}

/** The table and field an edge id or explicit pair refers to. */
function resolveField(
  diagram: Diagram,
  target: string | { tableId: string; columnId: string },
): { table: AppNode; column: Column } | null {
  let tableId: string;
  let columnId: string;
  if (typeof target === "string") {
    if (!isReferenceEdgeId(target)) return null;
    const edge = deriveReferenceEdges(diagram.data.nodes ?? []).find((e) => e.id === target);
    const sourceColumn = edge?.data?.sourceColumns?.[0];
    if (!edge || !sourceColumn) return null;
    tableId = edge.source;
    columnId = sourceColumn;
  } else {
    ({ tableId, columnId } = target);
  }
  const table = diagram.data.nodes.find((n) => n.id === tableId);
  const column = table?.data.columns.find((c) => c.id === columnId);
  return table && column ? { table, column } : null;
}

function isEditable(diagram: Diagram, table: AppNode): boolean {
  if (diagram.data.isLocked) {
    showError(i18n.t("document:toast.diagramLocked"));
    return false;
  }
  if (isNodeInLockedZone(table, diagram.data.zones ?? [])) {
    showError(i18n.t("document:toast.inLockedZone", { name: table.data.label }));
    return false;
  }
  return true;
}

function writeColumn(table: AppNode, columnId: string, update: (column: Column) => Column) {
  const columns = table.data.columns.map((c) => (c.id === columnId ? update(c) : c));
  useStore.getState().updateNode({ ...table, data: { ...table.data, columns } });
}

/** Points a field at another collection's field, or clears it with `null`. */
export function setFieldReference(
  target: string | { tableId: string; columnId: string },
  ref: Pick<FieldReference, "tableId" | "columnId"> | null,
): void {
  const diagram = activeDiagram();
  if (!diagram) return;
  const found = resolveField(diagram, target);
  if (!found || !isEditable(diagram, found.table)) return;
  writeColumn(found.table, found.column.id, (column) => {
    if (!ref) {
      const { ref: _removed, ...rest } = column;
      return rest as Column;
    }
    // A new target starts without the old edge bend.
    return { ...column, ref: { tableId: ref.tableId, columnId: ref.columnId } };
  });
}

/** Keeps the dragged route of a reference edge on the field that owns it; `{}` goes back to the automatic route. */
export function setReferenceRoute(edgeId: string, route: Pick<FieldReference, "centerX" | "centerY" | "bends">): void {
  const diagram = activeDiagram();
  if (!diagram || diagram.data.isLocked) return;
  const found = resolveField(diagram, edgeId);
  if (!found?.column.ref) return;
  writeColumn(found.table, found.column.id, (column) =>
    column.ref ? { ...column, ref: { ...withoutRoute(column.ref), ...route } } : column,
  );
}

/** Sets or clears the custom edge label of a field's reference. */
export function setReferenceLabel(target: { tableId: string; columnId: string }, label: string): void {
  const diagram = activeDiagram();
  if (!diagram) return;
  const found = resolveField(diagram, target);
  if (!found?.column.ref || !isEditable(diagram, found.table)) return;
  const text = label.trim();
  writeColumn(found.table, found.column.id, (column) => {
    if (!column.ref) return column;
    const { label: _previous, ...ref } = column.ref;
    return { ...column, ref: text ? { ...ref, label: text } : ref };
  });
}

/** Hides the "looks like a reference" suggestion for a field. */
export function dismissReferenceSuggestion(tableId: string, columnId: string): void {
  const diagram = activeDiagram();
  if (!diagram) return;
  const found = resolveField(diagram, { tableId, columnId });
  if (!found || !isEditable(diagram, found.table)) return;
  writeColumn(found.table, columnId, (column) => ({ ...column, refSuggestionDismissed: true }));
}

/** Replaces a reference with an embedded copy of the target collection's fields. */
export function embedFieldReference(tableId: string, columnId: string): boolean {
  const diagram = activeDiagram();
  if (!diagram) return false;
  const found = resolveField(diagram, { tableId, columnId });
  if (!found || !isEditable(diagram, found.table)) return false;
  const result = embedReference(diagram.data.nodes, tableId, columnId, getDialect(diagram.dbType).document);
  if ("error" in result) {
    showError(result.error);
    return false;
  }
  useStore.getState().updateCurrentDiagramData({ nodes: result.nodes });
  showSuccess(i18n.t("document:toast.embedded", { name: found.table.data.label }));
  return true;
}

/** Moves an embedded Object / Array-of-Object field into its own collection and references it. */
export function extractFieldToCollection(tableId: string, columnId: string): string | null {
  const diagram = activeDiagram();
  if (!diagram) return null;
  const found = resolveField(diagram, { tableId, columnId });
  if (!found || !isEditable(diagram, found.table)) return null;
  const result = extractToCollection(diagram.data.nodes, tableId, columnId, getDialect(diagram.dbType).document);
  if ("error" in result) {
    showError(result.error);
    return null;
  }
  useStore.getState().updateCurrentDiagramData({ nodes: result.nodes });
  const created = result.nodes.find((n) => n.id === result.newTableId);
  showSuccess(
    created
      ? i18n.t("document:toast.extracted", { field: found.column.name, name: created.data.label })
      : i18n.t("document:toast.extractedNew", { field: found.column.name }),
  );
  return result.newTableId;
}
