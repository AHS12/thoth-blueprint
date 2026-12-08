import { MONGODB_DOCUMENT_MODEL } from "@/lib/dialects";
import { type Column } from "@/lib/types";

/**
 * Nested document fields (MongoDB, Firestore).
 *
 * A collection's `columns` stays one flat array. A sub-field points at the
 * Object / Array-of-Object field it belongs to through `parentId`, and the
 * array is kept in depth-first order: every sub-field comes after its parent
 * and before the parent's next sibling. Renderers and the sidebar can then
 * walk it linearly. SQL tables never set `parentId`, so every helper here is a
 * no-op for them.
 */

/** Types a MongoDB Array field's elements can have; each dialect lists its own in `DocumentModel`. */
export const ARRAY_ITEM_TYPES = MONGODB_DOCUMENT_MODEL.arrayItemTypes;

export const DEFAULT_ARRAY_ITEM_TYPE = "String";

/**
 * Types that hold sub-fields: MongoDB `Object`, Firestore `Map`. The names
 * don't overlap between dialects, so the column alone says whether it nests.
 */
const CONTAINER_TYPES: readonly string[] = ["Object", "Map"];

export const isContainerType = (type: string | undefined): boolean => !!type && CONTAINER_TYPES.includes(type);

/** An `Object` / `Map`, or an `Array` of them: a field that can hold sub-fields. */
export function isContainerField(column: Pick<Column, "type" | "itemType">): boolean {
  return isContainerType(column.type) || (column.type === "Array" && isContainerType(column.itemType));
}

/** "Array<ObjectId>" for arrays with a known element type, otherwise the type itself. */
export function displayFieldType(column: Pick<Column, "type" | "itemType">): string {
  if (column.type === "Array" && column.itemType) return `Array<${column.itemType}>`;
  return column.type ?? "";
}

/** Nesting depth of every field (0 for top level). Unknown parents count as top level. */
export function fieldDepths(columns: readonly Column[]): Map<string, number> {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const depths = new Map<string, number>();
  const depthOf = (column: Column, guard: number): number => {
    const known = depths.get(column.id);
    if (known !== undefined) return known;
    const parent = column.parentId ? byId.get(column.parentId) : undefined;
    // `guard` stops a corrupt parent cycle from recursing forever.
    const depth = parent && guard < columns.length ? depthOf(parent, guard + 1) + 1 : 0;
    depths.set(column.id, depth);
    return depth;
  };
  for (const column of columns) depthOf(column, 0);
  return depths;
}

/** Dotted path of a field, e.g. `address.city` or `items.sku`. */
export function fieldPath(columns: readonly Column[], columnId: string): string {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const parts: string[] = [];
  let current = byId.get(columnId);
  for (let guard = 0; current && guard <= columns.length; guard++) {
    parts.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return parts.join(".");
}

/** Ids of a field and everything nested under it. */
export function subtreeIds(columns: readonly Column[], columnId: string): Set<string> {
  const ids = new Set<string>([columnId]);
  // Depth-first order puts descendants right after the field, but don't rely on it.
  let grew = true;
  while (grew) {
    grew = false;
    for (const column of columns) {
      if (column.parentId && ids.has(column.parentId) && !ids.has(column.id)) {
        ids.add(column.id);
        grew = true;
      }
    }
  }
  return ids;
}

export function hasSubFields(columns: readonly Column[], columnId: string): boolean {
  return columns.some((c) => c.parentId === columnId);
}

/**
 * Rebuilds depth-first order: siblings keep their relative order, children
 * follow their parent. A `parentId` pointing at a missing or non-container
 * field is dropped, so the field becomes top level instead of disappearing.
 */
export function normalizeFields(columns: readonly Column[]): Column[] {
  if (!columns.some((c) => c.parentId)) return [...columns];
  const byId = new Map(columns.map((c) => [c.id, c]));
  const fixed = columns.map((c) => {
    if (!c.parentId) return c;
    const parent = byId.get(c.parentId);
    if (parent && parent.id !== c.id && isContainerField(parent)) return c;
    const { parentId: _dropped, ...rest } = c;
    return rest as Column;
  });
  const children = new Map<string | undefined, Column[]>();
  for (const c of fixed) {
    const key = c.parentId;
    const list = children.get(key);
    if (list) list.push(c);
    else children.set(key, [c]);
  }
  const out: Column[] = [];
  const seen = new Set<string>();
  const visit = (c: Column) => {
    if (seen.has(c.id)) return;
    seen.add(c.id);
    out.push(c);
    for (const child of children.get(c.id) ?? []) visit(child);
  };
  for (const root of children.get(undefined) ?? []) visit(root);
  // Anything left belongs to a parent cycle: keep it, top level.
  for (const c of fixed) {
    if (!seen.has(c.id)) {
      const { parentId: _dropped, ...rest } = c;
      seen.add(c.id);
      out.push(rest as Column);
    }
  }
  return out;
}

/** Fields that are drawn: everything not nested under a collapsed field. */
export function visibleFieldIndices(columns: readonly Column[]): number[] {
  const hidden = new Set<string>();
  const visible: number[] = [];
  columns.forEach((column, index) => {
    // Hidden when a folded ancestor listed it, or (out-of-order input) its parent is hidden.
    if (hidden.has(column.id) || (column.parentId && hidden.has(column.parentId))) {
      hidden.add(column.id);
      return;
    }
    if (column.isCollapsed && isContainerField(column)) {
      for (const id of subtreeIds(columns, column.id)) if (id !== column.id) hidden.add(id);
    }
    visible.push(index);
  });
  return visible;
}

/** Inserts `child` as the last sub-field of `parentId`. */
export function insertSubField(columns: readonly Column[], parentId: string, child: Column): Column[] {
  const subtree = subtreeIds(columns, parentId);
  let insertAt = -1;
  columns.forEach((c, i) => {
    if (subtree.has(c.id)) insertAt = i;
  });
  const next = [...columns];
  next.splice(insertAt + 1, 0, { ...child, parentId });
  // Adding to a collapsed field would hide the new sub-field: open it.
  return next.map((c) => (c.id === parentId && c.isCollapsed ? { ...c, isCollapsed: false } : c));
}

/** Removes a field and everything nested under it. */
export function removeFieldTree(columns: readonly Column[], columnId: string): Column[] {
  const ids = subtreeIds(columns, columnId);
  return columns.filter((c) => !ids.has(c.id));
}

/**
 * Copies a field and its sub-fields with fresh ids, placed right after the
 * original subtree. Returns the new columns.
 */
export function duplicateFieldTree(
  columns: readonly Column[],
  columnId: string,
  newId: () => string,
): Column[] {
  const ids = subtreeIds(columns, columnId);
  const block = columns.filter((c) => ids.has(c.id));
  const idMap = new Map(block.map((c) => [c.id, newId()]));
  const copies = block.map((c) => {
    const copy: Column = { ...c, id: idMap.get(c.id) ?? newId(), pk: false };
    if (c.id === columnId) copy.name = `${c.name}_copy`;
    const copiedParent = c.parentId ? idMap.get(c.parentId) : undefined;
    if (copiedParent) copy.parentId = copiedParent;
    return copy;
  });
  let last = -1;
  columns.forEach((c, i) => {
    if (ids.has(c.id)) last = i;
  });
  const next = [...columns];
  next.splice(last + 1, 0, ...copies);
  return next;
}

/**
 * Moves `activeId` (with its sub-fields) to where `overId` is, only among
 * siblings. Returns null when the two fields have different parents.
 */
export function moveFieldAmongSiblings(
  columns: readonly Column[],
  activeId: string,
  overId: string,
): Column[] | null {
  const active = columns.find((c) => c.id === activeId);
  const over = columns.find((c) => c.id === overId);
  if (!active || !over || (active.parentId ?? null) !== (over.parentId ?? null)) return null;
  const siblings = columns.filter((c) => (c.parentId ?? null) === (active.parentId ?? null));
  const from = siblings.findIndex((c) => c.id === activeId);
  const to = siblings.findIndex((c) => c.id === overId);
  const order = [...siblings];
  const [moved] = order.splice(from, 1);
  if (!moved) return null;
  order.splice(to, 0, moved);
  // normalizeFields keeps each parent's children in input order, so listing the
  // reordered siblings first is enough; every other group keeps its order.
  const siblingSet = new Set(order.map((c) => c.id));
  const others = columns.filter((c) => !siblingSet.has(c.id));
  return normalizeFields([...order, ...others]);
}
