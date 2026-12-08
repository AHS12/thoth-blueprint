import { ARRAY_ITEM_TYPES, fieldPath, isContainerField, normalizeFields, subtreeIds } from "@/lib/document/fields";
import { canHoldReference, primaryKeyColumn } from "@/lib/document/references";
import { type AppNode, type Column } from "@/lib/types";

/**
 * MongoDB parts of AI patches: nested fields (`parent`), Array element types
 * (`itemType` or the `Array<T>` shorthand) and references (`references`).
 * Everything resolves against the simulated draft, by name or dotted path,
 * and fails the whole patch with a readable error instead of guessing.
 */

export interface MongoFieldInput {
  parent?: string | undefined;
  itemType?: string | undefined;
  references?: { collection: string; field?: string | undefined } | null | undefined;
}

type Result = { ok: true; columns: Column[] } | { ok: false; error: string };

/** "Array<ObjectId>" -> { type: "Array", itemType: "ObjectId" }; other types pass through. */
export function splitArrayType(raw: string): { type: string; itemType?: string } {
  const match = /^\s*Array\s*<\s*([A-Za-z0-9]+)\s*>\s*$/i.exec(raw);
  if (!match?.[1]) return { type: raw };
  return { type: "Array", itemType: match[1] };
}

/** The canonical spelling of an Array element type, or null when it isn't one. */
export function canonicalItemType(raw: string, allowed: readonly string[] = ARRAY_ITEM_TYPES): string | null {
  return allowed.find((t) => t.toLowerCase() === raw.trim().toLowerCase()) ?? null;
}

/** A field found by dotted path, or by a name that is unique in the collection. */
function findField(columns: readonly Column[], ref: string, exceptId?: string): Column | null | "ambiguous" {
  const byPath = columns.find((c) => c.id !== exceptId && fieldPath(columns, c.id) === ref);
  if (byPath) return byPath;
  const byName = columns.filter((c) => c.id !== exceptId && c.name === ref);
  if (byName.length > 1) return "ambiguous";
  return byName[0] ?? null;
}

/**
 * Applies `parent` and `references` inputs to a collection's columns.
 * `tables` are the draft's collections, including `self` with its new columns
 * so a collection can reference itself (categories.parentId -> categories).
 */
export function resolveMongoFields(
  self: { id: string; label: string },
  columns: Column[],
  inputs: ReadonlyMap<string, MongoFieldInput>,
  tables: readonly AppNode[],
): Result {
  let next = columns.map((c) => ({ ...c }));
  const label = self.label;

  // 1. Nesting.
  for (const [columnId, input] of inputs) {
    if (input.parent === undefined) continue;
    const column = next.find((c) => c.id === columnId);
    if (!column) continue;
    const parent = findField(next, input.parent, column.id);
    if (parent === "ambiguous") {
      return { ok: false, error: `Parent "${input.parent}" of "${column.name}" is ambiguous in "${label}": use its dotted path.` };
    }
    if (!parent) return { ok: false, error: `Parent field "${input.parent}" of "${column.name}" not found in "${label}".` };
    if (!isContainerField(parent)) {
      return {
        ok: false,
        error: `"${fieldPath(next, parent.id)}" in "${label}" can't hold sub-fields: make it Object / Map, or an Array of those.`,
      };
    }
    if (subtreeIds(next, column.id).has(parent.id)) {
      return { ok: false, error: `"${column.name}" can't be nested inside itself.` };
    }
    column.parentId = parent.id;
  }
  next = normalizeFields(next);

  // 2. Names are unique among siblings (the same name may appear under different parents).
  const seen = new Set<string>();
  for (const column of next) {
    const key = `${column.parentId ?? ""}\u0000${column.name.toLowerCase()}`;
    if (seen.has(key)) return { ok: false, error: `Duplicate field "${fieldPath(next, column.id)}" in "${label}".` };
    seen.add(key);
  }

  // 3. References.
  const selfNode = { id: self.id, data: { label, columns: next } } as AppNode;
  const candidates = [...tables.filter((t) => t.id !== self.id && !t.data.isDeleted), selfNode];
  for (const [columnId, input] of inputs) {
    if (input.references === undefined) continue;
    const index = next.findIndex((c) => c.id === columnId);
    const column = next[index];
    if (!column) continue;
    if (input.references === null) {
      const { ref: _cleared, ...rest } = column;
      next[index] = rest as Column;
      continue;
    }
    if (!canHoldReference(column)) {
      return {
        ok: false,
        error: `"${fieldPath(next, column.id)}" in "${label}" is ${column.type}: only id-holding types (ObjectId, UUID, String, Reference) or an Array of those can reference another collection.`,
      };
    }
    const wanted = input.references.collection.trim().toLowerCase();
    const target = candidates.find((t) => t.data.label.trim().toLowerCase() === wanted);
    if (!target) return { ok: false, error: `Referenced collection "${input.references.collection}" not found.` };
    let targetField: Column | null | "ambiguous" | undefined;
    if (input.references.field) targetField = findField(target.data.columns, input.references.field);
    else targetField = primaryKeyColumn(target);
    if (targetField === "ambiguous") {
      return { ok: false, error: `Field "${input.references.field}" is ambiguous in "${target.data.label}": use its dotted path.` };
    }
    if (!targetField) {
      return { ok: false, error: `Referenced field "${input.references.field ?? "key"}" not found in "${target.data.label}".` };
    }
    next[index] = { ...column, ref: { tableId: target.id, columnId: targetField.id } };
  }

  return { ok: true, columns: next };
}
