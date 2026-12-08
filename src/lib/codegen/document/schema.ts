import { getDialect } from "@/lib/dialects";
import { collectionPath, parentCollection } from "@/lib/document/subcollections";
import { type AppNode, type Column, type Diagram } from "@/lib/types";
import { toModelName, toSnakeIdentifier, uniqueName } from "../core/naming";

/**
 * The document-database model every MongoDB / Firestore generator reads, built
 * next to `CgSchema` (which models SQL tables). Worker-safe: no store, DOM or
 * `window` access.
 */

/** Database-neutral field type, mapped from a BSON or Firestore type. */
export type DocType =
  | "string" | "int" | "long" | "double" | "decimal" | "bool"
  | "date" | "timestamp" | "objectId" | "uuid" | "binary"
  | "object" | "array" | "geo" | "reference" | "vector" | "null" | "any";

const MONGO_TYPES: Record<string, DocType> = {
  ObjectId: "objectId", UUID: "uuid", String: "string", Int32: "int", Int64: "long",
  Double: "double", Decimal128: "decimal", Boolean: "bool", Date: "date", Timestamp: "timestamp",
  Binary: "binary", Object: "object", Array: "array", Point: "geo", Mixed: "any",
};

const FIRESTORE_TYPES: Record<string, DocType> = {
  String: "string", Integer: "long", Double: "double", Boolean: "bool", Timestamp: "timestamp",
  GeoPoint: "geo", Reference: "reference", Bytes: "binary", Map: "object", Array: "array",
  Null: "null", Vector: "vector", DocumentId: "string",
};

export type DocDialect = "mongodb" | "firestore";

export function docTypeOf(dialect: DocDialect, raw: string | undefined): DocType {
  if (!raw) return "any";
  return (dialect === "mongodb" ? MONGO_TYPES[raw] : FIRESTORE_TYPES[raw]) ?? "any";
}

export interface DocReference {
  /** Target collection id; resolve with `DocSchema.byId`. */
  collectionId: string;
  /** Dotted path of the target field. */
  field: string;
  /** Points at the target's key (`_id` / document ID). */
  isKey: boolean;
  /** An array of ids: many targets. */
  many: boolean;
}

export type DocDefault = { kind: "string"; value: string } | { kind: "number"; value: number } | { kind: "boolean"; value: boolean };

export interface DocField {
  id: string;
  name: string;
  /** Dotted path from the document root: address.city. */
  path: string;
  type: DocType;
  /** The type as drawn: ObjectId, Int32, Map, … */
  rawType: string;
  /** For arrays: the element type. */
  itemType?: DocType | undefined;
  rawItemType?: string | undefined;
  required: boolean;
  unique: boolean;
  enumValues: string[];
  default?: DocDefault | undefined;
  comment?: string | undefined;
  /** Sub-fields of an object, or of an array of objects. */
  children: DocField[];
  ref?: DocReference | undefined;
}

export interface DocIndexKey {
  path: string;
  /** 1 ascending, -1 descending. */
  order: 1 | -1;
  /** Firestore array-contains. */
  contains: boolean;
}

export interface DocIndex {
  name: string;
  keys: DocIndexKey[];
  unique: boolean;
  /** Firestore: COLLECTION_GROUP scope. */
  collectionGroup: boolean;
}

export interface DocCollection {
  id: string;
  /** As drawn, or snake_case with the naming option. */
  name: string;
  /** users -> User, order_items -> OrderItem; unique across the schema. */
  modelName: string;
  /** "users", or "users/{userId}/orders" for a Firestore subcollection. */
  path: string;
  parentId?: string | undefined;
  /** Name of the parent document's path parameter (userId). */
  parentDocParam?: string | undefined;
  key: { name: string; type: DocType; rawType: string; stored: boolean };
  /** Top-level fields (without the key); sub-fields hang off `children`. */
  fields: DocField[];
  indexes: DocIndex[];
  comment?: string | undefined;
  isCollectionGroup: boolean;
}

export interface DocSchema {
  name: string;
  dialect: DocDialect;
  collections: DocCollection[];
  byId: Map<string, DocCollection>;
  warnings: string[];
}

function parseDefault(column: Column): DocDefault | undefined {
  const value = column.defaultValue;
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "number") return { kind: "number", value };
  if (typeof value === "boolean") return { kind: "boolean", value };
  const text = String(value).trim();
  if (/^(true|false)$/i.test(text)) return { kind: "boolean", value: text.toLowerCase() === "true" };
  if (/^-?\d+(\.\d+)?$/.test(text)) return { kind: "number", value: Number(text) };
  return { kind: "string", value: text.replace(/^['"](.*)['"]$/, "$1") };
}

/** Every field in a tree, depth first. */
export function walkFields(fields: readonly DocField[], visit: (field: DocField, parent: DocField | undefined) => void, parent?: DocField): void {
  for (const field of fields) {
    visit(field, parent);
    walkFields(field.children, visit, field);
  }
}

/** Fields that hold sub-fields: objects, and arrays of objects. */
export const isEmbedded = (field: DocField): boolean =>
  field.children.length > 0 && (field.type === "object" || (field.type === "array" && field.itemType === "object"));

export function buildDocSchema(diagram: Diagram, naming: "preserve" | "snake" = "preserve"): DocSchema {
  const dialect: DocDialect = diagram.dbType === "firestore" ? "firestore" : "mongodb";
  const model = getDialect(diagram.dbType).document;
  const warnings: string[] = [];
  const tables = (diagram.data.nodes ?? [])
    .filter((n): n is AppNode => n.type === "table" && !n.data.isDeleted)
    .sort((a, b) => (a.data.order ?? 0) - (b.data.order ?? 0));
  const byNodeId = new Map(tables.map((t) => [t.id, t]));
  const names = new Map(tables.map((t) => [t.id, naming === "snake" ? toSnakeIdentifier(t.data.label.trim()) : t.data.label.trim()]));
  // Paths use the generated names.
  const renamed = new Map(tables.map((t) => [t.id, { ...t, data: { ...t.data, label: names.get(t.id) ?? t.data.label } } as AppNode]));
  const usedModels = new Set<string>();

  const collections: DocCollection[] = tables.map((table) => {
    const columns = table.data.columns ?? [];
    const keyColumn = columns.find((c) => c.pk && !c.parentId) ?? columns.find((c) => !c.parentId && c.name === model?.key.name);
    const keyName = keyColumn?.name ?? model?.key.name ?? "_id";
    const keyRaw = keyColumn?.type ?? model?.key.type ?? "ObjectId";
    const children = new Map<string | undefined, Column[]>();
    for (const c of columns) {
      if (c === keyColumn) continue;
      const list = children.get(c.parentId);
      if (list) list.push(c);
      else children.set(c.parentId, [c]);
    }
    const build = (column: Column, parentPath: string): DocField => {
      const path = parentPath ? `${parentPath}.${column.name}` : column.name;
      const type = docTypeOf(dialect, column.type);
      const field: DocField = {
        id: column.id,
        name: column.name,
        path,
        type,
        rawType: column.type,
        required: column.nullable === false,
        unique: !!column.isUnique,
        enumValues: column.enumValues ? column.enumValues.split(",").map((v) => v.trim()).filter(Boolean) : [],
        default: parseDefault(column),
        comment: column.comment || undefined,
        children: (children.get(column.id) ?? []).map((child) => build(child, path)),
      };
      if (type === "array") {
        field.itemType = docTypeOf(dialect, column.itemType ?? (dialect === "mongodb" ? "Mixed" : "String"));
        field.rawItemType = column.itemType;
      }
      return field;
    };
    const fields = (children.get(undefined) ?? []).map((c) => build(c, ""));
    const parent = parentCollection(table, byNodeId);
    const pathOf = (id: string) => {
      const node = renamed.get(id);
      return node ? collectionPath(node, renamed) : names.get(id) ?? "";
    };
    const indexes: DocIndex[] = (table.data.indices ?? []).flatMap((index) => {
      const keys: DocIndexKey[] = [];
      for (const columnId of index.columns) {
        const column = columns.find((c) => c.id === columnId);
        if (!column) continue;
        const path = column === keyColumn ? keyName : fieldPathOf(columns, column);
        const mode = index.fieldModes?.[columnId];
        keys.push({ path, order: mode === "DESCENDING" ? -1 : 1, contains: mode === "CONTAINS" });
      }
      if (!keys.length) return [];
      return [{
        name: index.name || `${names.get(table.id)}_${keys.map((k) => k.path).join("_")}`,
        keys,
        unique: !!index.isUnique || index.type === "UNIQUE",
        collectionGroup: index.queryScope === "COLLECTION_GROUP",
      }];
    });
    const name = names.get(table.id) ?? table.data.label;
    return {
      id: table.id,
      name,
      modelName: uniqueName(toModelName(name), usedModels),
      path: dialect === "firestore" ? pathOf(table.id) : name,
      parentId: parent?.id,
      parentDocParam: parent ? table.data.parentDocParam : undefined,
      key: { name: keyName, type: docTypeOf(dialect, keyRaw), rawType: keyRaw, stored: model?.key.stored ?? true },
      fields,
      indexes,
      comment: table.data.comment || undefined,
      isCollectionGroup: !!table.data.isCollectionGroup,
    };
  });

  // A field marked unique and a single-field unique index on it are the same index: keep the
  // named index and drop the flag, so generators don't declare it twice.
  for (const collection of collections) {
    const indexed = new Set(collection.indexes.filter((i) => i.unique && i.keys.length === 1).map((i) => i.keys[0]?.path));
    walkFields(collection.fields, (field) => {
      if (field.unique && indexed.has(field.path)) field.unique = false;
    });
  }

  const byId = new Map(collections.map((c) => [c.id, c]));
  // References, now that every collection exists.
  for (const collection of collections) {
    const table = byNodeId.get(collection.id);
    const columns = table?.data.columns ?? [];
    walkFields(collection.fields, (field) => {
      const column = columns.find((c) => c.id === field.id);
      const ref = column?.ref;
      if (!ref) return;
      const target = byId.get(ref.tableId);
      const targetTable = byNodeId.get(ref.tableId);
      const targetColumn = targetTable?.data.columns.find((c) => c.id === ref.columnId);
      if (!target || !targetTable || !targetColumn) {
        warnings.push(`${collection.name}.${field.path} references a collection or field that no longer exists; it was generated as a plain field.`);
        return;
      }
      const isKey = !!targetColumn.pk && !targetColumn.parentId;
      field.ref = {
        collectionId: target.id,
        field: isKey ? target.key.name : fieldPathOf(targetTable.data.columns, targetColumn),
        isKey,
        many: field.type === "array",
      };
    });
  }
  return { name: diagram.name, dialect, collections, byId, warnings };
}

function fieldPathOf(columns: readonly Column[], column: Column): string {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const parts: string[] = [];
  let current: Column | undefined = column;
  for (let guard = 0; current && guard <= columns.length; guard++) {
    parts.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return parts.join(".");
}
