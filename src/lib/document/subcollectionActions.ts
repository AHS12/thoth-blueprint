import { tableColors } from "@/lib/colors";
import { colors } from "@/lib/constants";
import { getDialect, initialPrimaryKeyColumn } from "@/lib/dialects";
import { type AppNode, type Diagram } from "@/lib/types";
import { findNonOverlappingPosition, isNodeInLockedZone } from "@/lib/utils";
import { i18n } from "@/i18n";
import { useStore } from "@/store/store";
import { showError } from "@/utils/toast";
import { defaultDocParam, wouldCreateCycle } from "./subcollections";

/**
 * Store mutations for Firestore subcollections. The canvas menu and the
 * sidebar both go through here, so lock checks live in one place.
 */

function activeDiagram(): Diagram | undefined {
  const { diagramsMap, selectedDiagramId } = useStore.getState();
  return selectedDiagramId === null ? undefined : diagramsMap.get(selectedDiagramId);
}

function editable(diagram: Diagram, table: AppNode): boolean {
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

/** Creates an empty subcollection under `parentId`, to the right of it. Returns the new id. */
export function addSubcollection(parentId: string): string | null {
  const diagram = activeDiagram();
  if (!diagram || !getDialect(diagram.dbType).document?.subcollections) return null;
  const parent = diagram.data.nodes.find((n) => n.id === parentId && !n.data.isDeleted);
  if (!parent || !editable(diagram, parent)) return null;

  const live = diagram.data.nodes.filter((n) => !n.data.isDeleted);
  const siblings = live.filter((n) => n.data.parentCollectionId === parentId).length;
  const label = `subcollection_${siblings + 1}`;
  const wanted = { x: parent.position.x + 380, y: parent.position.y + siblings * 60 };
  const position = findNonOverlappingPosition(live, wanted, 288, 120, 40);
  const node: AppNode = {
    id: `${label}-${Date.now()}`,
    type: "table",
    position,
    data: {
      label,
      color: parent.data.color ?? tableColors[live.length % tableColors.length] ?? colors.DEFAULT_TABLE_COLOR,
      columns: [initialPrimaryKeyColumn(diagram.dbType)],
      order: live.length,
      parentCollectionId: parentId,
      parentDocParam: defaultDocParam(parent.data.label),
    },
  };
  useStore.getState().addNode(node);
  return node.id;
}

/**
 * Moves a collection under another one (or back to the root with `null`),
 * refusing to nest a collection under its own subcollection.
 */
export function setParentCollection(childId: string, parentId: string | null, docParam?: string): void {
  const diagram = activeDiagram();
  if (!diagram) return;
  const child = diagram.data.nodes.find((n) => n.id === childId);
  if (!child || !editable(diagram, child)) return;
  if (parentId && wouldCreateCycle(diagram.data.nodes, childId, parentId)) {
    showError(i18n.t("document:toast.nestCycle"));
    return;
  }
  const { parentCollectionId: _p, parentDocParam: _d, ...rest } = child.data;
  const parent = parentId ? diagram.data.nodes.find((n) => n.id === parentId) : undefined;
  const data = parent
    ? { ...rest, parentCollectionId: parent.id, parentDocParam: docParam?.trim() || child.data.parentDocParam || defaultDocParam(parent.data.label) }
    : rest;
  useStore.getState().updateNode({ ...child, data });
}

/** Renames the parent document's path parameter: `{userId}` in users/{userId}/orders. */
export function setParentDocParam(childId: string, docParam: string): void {
  const diagram = activeDiagram();
  if (!diagram) return;
  const child = diagram.data.nodes.find((n) => n.id === childId);
  if (!child?.data.parentCollectionId || !editable(diagram, child)) return;
  const cleaned = docParam.replace(/[^A-Za-z0-9_]/g, "");
  if (!cleaned) return;
  useStore.getState().updateNode({ ...child, data: { ...child.data, parentDocParam: cleaned } });
}

/** Flags a collection as also queried as a collection group. */
export function setCollectionGroup(tableId: string, value: boolean): void {
  const diagram = activeDiagram();
  if (!diagram) return;
  const table = diagram.data.nodes.find((n) => n.id === tableId);
  if (!table || !editable(diagram, table)) return;
  const { isCollectionGroup: _old, ...rest } = table.data;
  useStore.getState().updateNode({ ...table, data: value ? { ...rest, isCollectionGroup: true } : rest });
}
