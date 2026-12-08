import { DbRelationship } from "@/lib/constants";
import { getDialect } from "@/lib/dialects";
import { type AppEdge, type AppNode, type Diagram } from "@/lib/types";
import { primaryKeyColumn } from "./references";

/**
 * Firestore subcollections.
 *
 * A subcollection is a collection card whose `parentCollectionId` names the
 * collection its documents live under. Like references, the parent link is
 * derived from that field every time it's needed and never stored as an edge.
 */

export const SUBCOLLECTION_EDGE_PREFIX = "sub:";

export function subcollectionEdgeId(childId: string): string {
  return `${SUBCOLLECTION_EDGE_PREFIX}${childId}`;
}

export function isSubcollectionEdgeId(edgeId: string | null | undefined): boolean {
  return !!edgeId && edgeId.startsWith(SUBCOLLECTION_EDGE_PREFIX);
}

/** The child id of a subcollection edge. */
export function subcollectionChildId(edgeId: string): string {
  return edgeId.slice(SUBCOLLECTION_EDGE_PREFIX.length);
}

const activeTables = (nodes: readonly AppNode[]) => nodes.filter((n) => n.type === "table" && !n.data.isDeleted);

/** users -> userId, order_items -> orderItemId, categories -> categoryId. */
export function defaultDocParam(collectionLabel: string): string {
  const words = collectionLabel.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const last = words.pop() ?? "doc";
  const singular = /ies$/i.test(last)
    ? last.replace(/ies$/i, "y")
    : /(ss|x|ch|sh)es$/i.test(last)
      ? last.replace(/es$/i, "")
      : /s$/i.test(last) && !/ss$/i.test(last)
        ? last.slice(0, -1)
        : last;
  const parts = [...words, singular];
  const camel = parts
    .map((w, i) => (i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w.charAt(0).toUpperCase() + w.slice(1)))
    .join("");
  return `${camel || "doc"}Id`;
}

/** The live parent of a collection, if it has one that still exists. */
export function parentCollection(node: AppNode, byId: ReadonlyMap<string, AppNode>): AppNode | undefined {
  const parentId = node.data.parentCollectionId;
  if (!parentId || parentId === node.id) return undefined;
  const parent = byId.get(parentId);
  return parent && !parent.data.isDeleted ? parent : undefined;
}

/** Ancestors from the root down, stopping at a cycle or a missing parent. */
export function collectionAncestors(node: AppNode, byId: ReadonlyMap<string, AppNode>): AppNode[] {
  const chain: AppNode[] = [];
  const seen = new Set<string>([node.id]);
  let current = parentCollection(node, byId);
  while (current && !seen.has(current.id)) {
    chain.unshift(current);
    seen.add(current.id);
    current = parentCollection(current, byId);
  }
  return chain;
}

/** `users/{userId}/orders` for a subcollection, the label for a root collection. */
export function collectionPath(node: AppNode, byId: ReadonlyMap<string, AppNode>): string {
  const ancestors = collectionAncestors(node, byId);
  if (ancestors.length === 0) return node.data.label;
  const chain = [...ancestors, node];
  const parts: string[] = [];
  chain.forEach((collection, i) => {
    parts.push(collection.data.label);
    const child = chain[i + 1];
    if (child) parts.push(`{${child.data.parentDocParam || defaultDocParam(collection.data.label)}}`);
  });
  return parts.join("/");
}

/** Collection paths of every live collection, by node id. */
export function collectionPaths(nodes: readonly AppNode[]): Map<string, string> {
  const tables = activeTables(nodes);
  const byId = new Map(tables.map((t) => [t.id, t]));
  return new Map(tables.map((t) => [t.id, collectionPath(t, byId)]));
}

/** Ids of every collection nested (at any depth) under `rootId`, not including it. */
export function subcollectionDescendants(nodes: readonly AppNode[], rootId: string): Set<string> {
  const ids = new Set<string>();
  const frontier = [rootId];
  while (frontier.length) {
    const parentId = frontier.pop();
    for (const node of nodes) {
      if (node.type !== "table" || node.data.parentCollectionId !== parentId || ids.has(node.id) || node.id === rootId) continue;
      ids.add(node.id);
      frontier.push(node.id);
    }
  }
  return ids;
}

/** Whether making `parentId` the parent of `childId` would nest a collection under itself. */
export function wouldCreateCycle(nodes: readonly AppNode[], childId: string, parentId: string): boolean {
  return childId === parentId || subcollectionDescendants(nodes, childId).has(parentId);
}

/**
 * One solid edge per subcollection, from the parent's document ID row to the
 * child's: "each parent document holds many child documents".
 */
export function deriveSubcollectionEdges(nodes: readonly AppNode[]): AppEdge[] {
  const tables = activeTables(nodes);
  const byId = new Map(tables.map((t) => [t.id, t]));
  const edges: AppEdge[] = [];
  for (const child of tables) {
    const parent = parentCollection(child, byId);
    if (!parent) continue;
    const parentKey = primaryKeyColumn(parent);
    const childKey = primaryKeyColumn(child);
    if (!parentKey || !childKey) continue;
    edges.push({
      id: subcollectionEdgeId(child.id),
      source: parent.id,
      target: child.id,
      sourceHandle: `${parentKey.id}-right-source`,
      targetHandle: `${childKey.id}-left-target`,
      type: "custom",
      deletable: false,
      data: { relationship: DbRelationship.ONE_TO_MANY, kind: "subcollection" },
    });
  }
  return edges;
}

/** Subcollection edges of a diagram whose dialect has subcollections; none otherwise. */
export function diagramSubcollectionEdges(diagram: Pick<Diagram, "dbType" | "data"> | undefined | null): AppEdge[] {
  if (!diagram || !getDialect(diagram.dbType).document?.subcollections) return [];
  return deriveSubcollectionEdges(diagram.data.nodes ?? []);
}

/**
 * Remaps parent links after collections are pasted: a parent that was pasted
 * along with its child follows the copy; others keep their parent.
 */
export function remapParentCollection(node: AppNode, tableIdMap: ReadonlyMap<string, string>): AppNode {
  const parentId = node.data.parentCollectionId;
  if (!parentId) return node;
  const copied = tableIdMap.get(parentId);
  return copied ? { ...node, data: { ...node.data, parentCollectionId: copied } } : node;
}

/**
 * Collections in list order with each subcollection right after its parent
 * (siblings keep their relative order), plus each one's nesting depth.
 */
export function subcollectionTreeOrder(nodes: readonly AppNode[]): { order: AppNode[]; depth: Map<string, number> } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string | undefined, AppNode[]>();
  for (const node of nodes) {
    const parentId = node.data.parentCollectionId;
    const key = parentId && parentId !== node.id && byId.has(parentId) ? parentId : undefined;
    const list = children.get(key);
    if (list) list.push(node);
    else children.set(key, [node]);
  }
  const order: AppNode[] = [];
  const depth = new Map<string, number>();
  const visit = (node: AppNode, level: number) => {
    if (depth.has(node.id)) return;
    depth.set(node.id, level);
    order.push(node);
    for (const child of children.get(node.id) ?? []) visit(child, level + 1);
  };
  for (const root of children.get(undefined) ?? []) visit(root, 0);
  // Collections caught in a parent cycle: list them at the root rather than drop them.
  for (const node of nodes) visit(node, 0);
  return { order, depth };
}
