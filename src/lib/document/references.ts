import { DbRelationship } from "@/lib/constants";
import { getDialect } from "@/lib/dialects";
import { withoutRoute } from "@/lib/edgeBends";
import { type AppEdge, type AppNode, type Column, type Diagram, type FieldReference } from "@/lib/types";
import { fieldPath } from "./fields";
import { i18n } from "@/i18n";

/**
 * Document references (MongoDB, Firestore).
 *
 * A reference belongs to a field (`column.ref`), never to the canvas. The
 * edges drawn for a MongoDB diagram are derived from those fields every time
 * they are needed, so there is one source of truth and nothing to keep in
 * sync through undo, paste, checkpoints or AI patches. A bend the user drags
 * into a reference edge is kept on the field's `ref` too.
 */

/**
 * Scalar types that can hold the id of another document, across dialects:
 * MongoDB `ObjectId` / `UUID` / `String`, Firestore `Reference` / `String`.
 * Each dialect's type list only offers its own.
 */
export const REFERENCE_SCALAR_TYPES = ["ObjectId", "UUID", "String", "Reference", "relation"] as const;

const isReferenceScalar = (type: string | undefined) =>
  !!type && (REFERENCE_SCALAR_TYPES as readonly string[]).includes(type);

/** `ObjectId`, `UUID`, `String`, `Reference`, or an Array of one of those. */
export function canHoldReference(column: Pick<Column, "type" | "itemType">): boolean {
  if (column.type === "Array") return isReferenceScalar(column.itemType);
  return isReferenceScalar(column.type);
}

/** An Array of ids, or a PocketBase relation field that allows more than one record. */
export function holdsManyReferences(column: Pick<Column, "type" | "pocketbase">): boolean {
  if (column.type === "Array") return true;
  if (column.type !== "relation") return false;
  const maxSelect = column.pocketbase?.options?.maxSelect;
  return typeof maxSelect === "number" && maxSelect !== 1;
}

/**
 * Cardinality worked out from the field's type, never chosen by hand: a
 * single id means many documents point at one; an array of ids is many-to-many.
 */
export function referenceRelationship(column: Pick<Column, "type" | "pocketbase">): DbRelationship {
  return holdsManyReferences(column) ? DbRelationship.MANY_TO_MANY : DbRelationship.MANY_TO_ONE;
}

/** Plain-language cardinality for the inspector. */
export function describeCardinality(column: Pick<Column, "type" | "pocketbase">, sourceLabel: string, targetLabel: string): string {
  return holdsManyReferences(column)
    ? i18n.t("document:referenceCardinality.listsMany", { source: sourceLabel, target: targetLabel })
    : i18n.t("document:referenceCardinality.manyToOne", { source: sourceLabel, target: targetLabel });
}

export const REFERENCE_EDGE_PREFIX = "ref:";

export function referenceEdgeId(tableId: string, columnId: string): string {
  return `${REFERENCE_EDGE_PREFIX}${tableId}:${columnId}`;
}

export function isReferenceEdgeId(edgeId: string | null | undefined): boolean {
  return !!edgeId && edgeId.startsWith(REFERENCE_EDGE_PREFIX);
}

const activeTables = (nodes: readonly AppNode[]) => nodes.filter((n) => n.type === "table" && !n.data.isDeleted);

export type ReferenceStatus = "ok" | "missing-collection" | "missing-field";

/** Whether a field's reference still points at something that exists. */
export function referenceStatus(ref: FieldReference, nodes: readonly AppNode[]): ReferenceStatus {
  const target = nodes.find((n) => n.id === ref.tableId && !n.data.isDeleted);
  if (!target) return "missing-collection";
  if (!target.data.columns.some((c) => c.id === ref.columnId)) return "missing-field";
  return "ok";
}

/** One edge per field whose reference resolves. Broken references draw nothing. */
export function deriveReferenceEdges(nodes: readonly AppNode[]): AppEdge[] {
  const tables = activeTables(nodes);
  const byId = new Map(tables.map((t) => [t.id, t]));
  const edges: AppEdge[] = [];
  for (const table of tables) {
    for (const column of table.data.columns ?? []) {
      const ref = column.ref;
      if (!ref) continue;
      const target = byId.get(ref.tableId);
      if (!target || !target.data.columns.some((c) => c.id === ref.columnId)) continue;
      edges.push({
        id: referenceEdgeId(table.id, column.id),
        source: table.id,
        target: target.id,
        sourceHandle: `${column.id}-right-source`,
        targetHandle: `${ref.columnId}-left-target`,
        type: "custom",
        deletable: false,
        data: {
          relationship: referenceRelationship(column),
          kind: "reference",
          sourceColumns: [column.id],
          targetColumns: [ref.columnId],
          ...(ref.centerX !== undefined ? { centerX: ref.centerX } : {}),
          ...(ref.centerY !== undefined ? { centerY: ref.centerY } : {}),
          ...(ref.bends ? { bends: ref.bends } : {}),
          ...(ref.label ? { label: ref.label } : {}),
        },
      });
    }
  }
  return edges;
}

/** The relationships of a diagram: stored edges for SQL, derived references for MongoDB. */
export function diagramEdges(diagram: Pick<Diagram, "dbType" | "data"> | undefined | null): AppEdge[] {
  if (!diagram) return [];
  if (getDialect(diagram.dbType).fieldReferences) return deriveReferenceEdges(diagram.data.nodes ?? []);
  return diagram.data.edges ?? [];
}

export interface ReferenceTarget {
  tableId: string;
  tableLabel: string;
  columnId: string;
  /** Dotted path of the target field. */
  columnPath: string;
}

/** Fields a reference can point at: each collection's key and unique fields, key first. */
export function referenceTargets(nodes: readonly AppNode[]): ReferenceTarget[] {
  const targets: ReferenceTarget[] = [];
  for (const table of activeTables(nodes)) {
    const columns = table.data.columns ?? [];
    const keys = columns.filter((c) => c.pk || c.isUnique);
    keys.sort((a, b) => Number(!!b.pk) - Number(!!a.pk));
    for (const column of keys) {
      targets.push({
        tableId: table.id,
        tableLabel: table.data.label,
        columnId: column.id,
        columnPath: fieldPath(columns, column.id),
      });
    }
  }
  return targets;
}

/** The key field of a collection (`_id`), the default target of a reference. */
export function primaryKeyColumn(table: AppNode): Column | undefined {
  const columns = table.data.columns ?? [];
  return columns.find((c) => c.pk && !c.parentId) ?? columns.find((c) => c.name === "_id");
}

const singularize = (word: string) => {
  if (/ies$/i.test(word)) return word.replace(/ies$/i, "y");
  if (/(ss|x|ch|sh)es$/i.test(word)) return word.replace(/es$/i, "");
  if (/s$/i.test(word) && !/ss$/i.test(word)) return word.slice(0, -1);
  return word;
};

const normalizeName = (name: string) => singularize(name.replace(/[_\-\s]/g, "").toLowerCase());

/**
 * A likely target for a field named like `userId`, `user_id`, `authorIds` or
 * `store_ids`: the collection whose name matches the stem (users, user, …).
 */
export function suggestReference(
  column: Column,
  table: AppNode,
  nodes: readonly AppNode[],
): { tableId: string; columnId: string; tableLabel: string } | null {
  if (column.ref || column.refSuggestionDismissed || column.pk || !canHoldReference(column)) return null;
  const match = /^(.+?)(?:_ids?|Ids?|IDs?)$/.exec(column.name);
  const stem = match?.[1];
  if (!stem) return null;
  const wanted = normalizeName(stem);
  if (!wanted) return null;
  for (const candidate of activeTables(nodes)) {
    if (candidate.id === table.id && wanted !== normalizeName(table.data.label)) continue;
    if (normalizeName(candidate.data.label) !== wanted) continue;
    const key = primaryKeyColumn(candidate);
    if (!key) return null;
    return { tableId: candidate.id, columnId: key.id, tableLabel: candidate.data.label };
  }
  return null;
}

/**
 * Remaps references after collections are pasted: a reference to a collection
 * that was pasted along with it follows the copy; others keep their target.
 */
export function remapReferences(
  columns: readonly Column[],
  tableIdMap: ReadonlyMap<string, string>,
  columnIdMap: ReadonlyMap<string, string>,
): Column[] {
  return columns.map((column) => {
    if (!column.ref) return column;
    const tableId = tableIdMap.get(column.ref.tableId);
    if (!tableId) return column;
    // The copies lie elsewhere, so the original line's bends don't fit them.
    return { ...column, ref: { ...withoutRoute(column.ref), tableId, columnId: columnIdMap.get(column.ref.columnId) ?? column.ref.columnId } };
  });
}
