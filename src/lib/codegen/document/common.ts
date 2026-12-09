import { safeIdentifier, singularize, toCamelCase, toPascalCase, uniqueName } from "../core/naming";
import { type DocCollection, type DocField, type DocSchema, isEmbedded, walkFields } from "./schema";

/** A class / struct / sub-schema generated for an embedded object or array of objects. */
export interface EmbeddedType {
  name: string;
  owner: DocCollection;
  field: DocField;
}

/**
 * Names for every embedded object type in the schema: `users.address` ->
 * UserAddress, `orders.items[]` -> OrderItem. Unique across the schema and
 * the model names.
 */
export function embeddedTypes(
  schema: DocSchema,
  reserved: ReadonlySet<string> = new Set(),
): { byFieldId: Map<string, EmbeddedType>; ofCollection: Map<string, EmbeddedType[]> } {
  const used = new Set<string>(schema.collections.map((c) => c.modelName));
  const byFieldId = new Map<string, EmbeddedType>();
  const ofCollection = new Map<string, EmbeddedType[]>();
  for (const collection of schema.collections) {
    const list: EmbeddedType[] = [];
    walkFields(collection.fields, (field) => {
      if (!isEmbedded(field)) return;
      const stem = field.type === "array" ? singularize(field.name) : field.name;
      const base = safeIdentifier(`${collection.modelName}${toPascalCase(stem) || "Item"}`, reserved, false);
      const type: EmbeddedType = { name: uniqueName(base, used), owner: collection, field };
      byFieldId.set(field.id, type);
      list.push(type);
    });
    ofCollection.set(collection.id, list);
  }
  return { byFieldId, ofCollection };
}

/** The collection a field references, if it resolves. */
export function refTarget(schema: DocSchema, field: DocField): DocCollection | undefined {
  return field.ref ? schema.byId.get(field.ref.collectionId) : undefined;
}

/** Top-level referencing fields pointing at each collection: the other side of every reference. */
export function incomingReferences(schema: DocSchema): Map<string, { from: DocCollection; field: DocField }[]> {
  const incoming = new Map<string, { from: DocCollection; field: DocField }[]>();
  for (const collection of schema.collections) {
    for (const field of collection.fields) {
      if (!field.ref) continue;
      const list = incoming.get(field.ref.collectionId) ?? [];
      list.push({ from: collection, field });
      incoming.set(field.ref.collectionId, list);
    }
  }
  return incoming;
}

/**
 * Name of the relation property for a referencing field: authorId -> author,
 * tagIds -> tags, owner_id -> owner. Falls back to `<name>Ref`.
 */
export function relationName(field: DocField, used: ReadonlySet<string>): string {
  const stem = field.name.replace(/(_ids|Ids|IDs)$/, "s").replace(/(_id|Id|ID)$/, "");
  let name = toCamelCase(stem && stem !== field.name ? stem : `${field.name}Ref`) || `${toCamelCase(field.name)}Ref`;
  if (used.has(name)) name = `${name}Ref`;
  return name;
}

/** Name for the back side of a reference: posts on User for Post.authorId. */
export function backRelationName(from: DocCollection, used: ReadonlySet<string>): string {
  let name = toCamelCase(from.name) || "items";
  let n = 2;
  while (used.has(name)) name = `${toCamelCase(from.name)}${n++}`;
  return name;
}

/** "Subcollection of users/{userId}" for comments. */
export function locationComment(collection: DocCollection): string | undefined {
  return collection.parentId ? `Subcollection: ${collection.path}` : undefined;
}

/** Valid identifier for a field name, keeping it when it already is one. */
export function fieldIdentifier(name: string, reserved: ReadonlySet<string>, caseSensitive = true): string {
  return safeIdentifier(name, reserved, caseSensitive);
}

/** A file-safe base name for a model. */
export const fileBase = (name: string): string => name.replace(/[^A-Za-z0-9_]/g, "_");

export { isEmbedded };
