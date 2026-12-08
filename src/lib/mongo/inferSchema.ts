import { tableColors } from "@/lib/colors";
import { colors } from "@/lib/constants";
import { type AppNode, type Column, type Diagram } from "@/lib/types";
import { normalizeFields } from "./fields";
import { suggestReference } from "./references";

/**
 * Builds MongoDB collections from sample documents or `$jsonSchema`
 * validators, entirely in the browser. Output is diagram data whose
 * collections carry nested fields (parentId) and, where names make it
 * obvious, references.
 */

/** A field is required (not nullable) when it is present and not null in this share of samples. */
export const REQUIRED_THRESHOLD = 0.95;
const MAX_DEPTH = 8;
const MAX_FIELDS_PER_COLLECTION = 600;

type Bson =
  | "ObjectId" | "UUID" | "String" | "Int32" | "Int64" | "Double" | "Decimal128"
  | "Boolean" | "Date" | "Timestamp" | "Binary" | "Object" | "Array" | "Point" | "Mixed" | "Null";

const INT32_MAX = 2 ** 31 - 1;
const HEX24 = /^[0-9a-f]{24}$/i;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** BSON type of a value in relaxed or canonical Extended JSON, or plain JSON. */
export function bsonTypeOf(value: unknown, fieldName = ""): Bson {
  if (value === null || value === undefined) return "Null";
  if (typeof value === "boolean") return "Boolean";
  if (typeof value === "number") {
    if (Number.isInteger(value)) return Math.abs(value) > INT32_MAX ? "Int64" : "Int32";
    return "Double";
  }
  if (typeof value === "string") {
    // Plain JSON exports often write ObjectIds as hex strings: trust it for _id / …Id fields.
    if (HEX24.test(value) && (fieldName === "_id" || /(Id|_id)$/.test(fieldName))) return "ObjectId";
    return "String";
  }
  if (Array.isArray(value)) return "Array";
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length === 1) {
      switch (keys[0]) {
        case "$oid": return "ObjectId";
        case "$date": return "Date";
        case "$numberInt": return "Int32";
        case "$numberLong": return "Int64";
        case "$numberDouble": return "Double";
        case "$numberDecimal": return "Decimal128";
        case "$timestamp": return "Timestamp";
        case "$uuid": return "UUID";
        case "$binary": {
          const sub = (value["$binary"] as { subType?: string } | undefined)?.subType;
          return sub === "04" ? "UUID" : "Binary";
        }
        default: break;
      }
    }
    if (value["type"] === "Point" && Array.isArray(value["coordinates"])) return "Point";
    return "Object";
  }
  return "Mixed";
}

/** Two observed types become one: numbers widen, anything else unrelated is Mixed. */
function merge(a: Bson | undefined, b: Bson): Bson {
  if (!a || a === b) return b;
  if (b === "Null") return a;
  if (a === "Null") return b;
  const numeric: Bson[] = ["Int32", "Int64", "Double", "Decimal128"];
  if (numeric.includes(a) && numeric.includes(b)) {
    if (a === "Decimal128" || b === "Decimal128") return "Decimal128";
    if (a === "Double" || b === "Double") return "Double";
    return "Int64";
  }
  return "Mixed";
}

/** What was seen at one path across all samples. */
interface FieldStats {
  name: string;
  type?: Bson;
  itemType?: Bson;
  present: number;
  nonNull: number;
  children: Map<string, FieldStats>;
  /** Number of objects seen at this path (the denominator for children). */
  objects: number;
}

const newStats = (name: string): FieldStats => ({ name, present: 0, nonNull: 0, children: new Map(), objects: 0 });

function observeObject(target: FieldStats, doc: Record<string, unknown>, depth: number) {
  target.objects += 1;
  for (const [key, value] of Object.entries(doc)) {
    let stats = target.children.get(key);
    if (!stats) {
      if (target.children.size >= MAX_FIELDS_PER_COLLECTION) continue;
      stats = newStats(key);
      target.children.set(key, stats);
    }
    observeValue(stats, value, depth);
  }
}

function observeValue(stats: FieldStats, value: unknown, depth: number) {
  stats.present += 1;
  const type = bsonTypeOf(value, stats.name);
  if (type !== "Null") stats.nonNull += 1;
  stats.type = merge(stats.type, type);
  if (depth >= MAX_DEPTH) return;
  if (type === "Object" && isPlainObject(value)) observeObject(stats, value, depth + 1);
  if (type === "Array" && Array.isArray(value)) {
    for (const item of value) {
      const itemType = bsonTypeOf(item, stats.name);
      if (itemType === "Null") continue;
      stats.itemType = merge(stats.itemType, itemType);
      if (itemType === "Object" && isPlainObject(item)) observeObject(stats, item, depth + 1);
    }
  }
}

let idCounter = 0;
const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;

function statsToColumns(parent: FieldStats, parentId: string | undefined, out: Column[]) {
  const children = [...parent.children.values()];
  // _id first at the top level, as MongoDB stores it.
  if (!parentId) children.sort((a, b) => Number(b.name === "_id") - Number(a.name === "_id"));
  for (const stats of children) {
    const type: Bson = !stats.type || stats.type === "Null" ? "Mixed" : stats.type;
    const share = parent.objects > 0 ? stats.nonNull / parent.objects : 0;
    const column: Column = {
      id: newId("col"),
      name: stats.name,
      type,
      nullable: share < REQUIRED_THRESHOLD,
    };
    if (!parentId && stats.name === "_id") {
      column.pk = true;
      column.nullable = false;
    }
    if (parentId) column.parentId = parentId;
    if (type === "Array") column.itemType = !stats.itemType || stats.itemType === "Null" ? "Mixed" : stats.itemType;
    out.push(column);
    const holdsObjects = type === "Object" || (type === "Array" && column.itemType === "Object");
    if (holdsObjects && stats.children.size > 0) statsToColumns(stats, column.id, out);
  }
}

/** Fields of one collection inferred from its sample documents. */
export function inferFieldsFromDocuments(documents: readonly unknown[]): Column[] {
  const root = newStats("");
  for (const doc of documents) if (isPlainObject(doc)) observeObject(root, doc, 0);
  const columns: Column[] = [];
  statsToColumns(root, undefined, columns);
  if (!columns.some((c) => c.name === "_id" && !c.parentId)) {
    columns.unshift({ id: newId("col"), name: "_id", type: "ObjectId", pk: true, nullable: false });
  }
  return normalizeFields(columns);
}

// ---- $jsonSchema ----------------------------------------------------------

type JsonSchema = {
  bsonType?: string | string[];
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema | JsonSchema[];
  enum?: unknown[];
  description?: string;
  title?: string;
};

const JSON_SCHEMA_TYPES: Record<string, Bson> = {
  objectId: "ObjectId", string: "String", int: "Int32", long: "Int64", double: "Double",
  decimal: "Decimal128", number: "Double", bool: "Boolean", boolean: "Boolean", date: "Date",
  timestamp: "Timestamp", binData: "Binary", object: "Object", array: "Array", integer: "Int64",
  uuid: "UUID", null: "Null",
};

function schemaType(schema: JsonSchema): { type: Bson; nullable: boolean } {
  const raw = schema.bsonType ?? schema.type ?? (schema.properties ? "object" : undefined);
  const list = (Array.isArray(raw) ? raw : raw ? [raw] : []).map(String);
  const nullable = list.includes("null");
  const types = list.filter((t) => t !== "null").map((t) => JSON_SCHEMA_TYPES[t] ?? "Mixed");
  if (types.length === 0) return { type: schema.enum ? "String" : "Mixed", nullable };
  const type = types.reduce<Bson | undefined>((acc, t) => merge(acc, t), undefined) ?? "Mixed";
  return { type, nullable };
}

function schemaToColumns(schema: JsonSchema, parentId: string | undefined, out: Column[], depth: number) {
  const required = new Set(schema.required ?? []);
  for (const [name, prop] of Object.entries(schema.properties ?? {})) {
    const { type, nullable } = schemaType(prop);
    const column: Column = { id: newId("col"), name, type, nullable: nullable || !required.has(name) };
    if (parentId) column.parentId = parentId;
    if (!parentId && name === "_id") {
      column.pk = true;
      column.nullable = false;
    }
    if (prop.description) column.comment = prop.description;
    if (prop.enum?.length) column.enumValues = prop.enum.map(String).join(",");
    let childSchema: JsonSchema | undefined;
    if (type === "Array") {
      const items = Array.isArray(prop.items) ? prop.items[0] : prop.items;
      column.itemType = items ? schemaType(items).type : "Mixed";
      if (column.itemType === "Null") column.itemType = "Mixed";
      if (column.itemType === "Object") childSchema = items;
    } else if (type === "Object") {
      childSchema = prop;
    }
    out.push(column);
    if (childSchema?.properties && depth < MAX_DEPTH) schemaToColumns(childSchema, column.id, out, depth + 1);
  }
}

/** Fields of one collection from its `$jsonSchema`. */
export function fieldsFromJsonSchema(schema: JsonSchema): Column[] {
  const columns: Column[] = [];
  schemaToColumns(schema, undefined, columns, 0);
  if (!columns.some((c) => c.name === "_id" && !c.parentId)) {
    columns.unshift({ id: newId("col"), name: "_id", type: "ObjectId", pk: true, nullable: false });
  }
  return normalizeFields(columns);
}

// ---- Input parsing ----------------------------------------------------------

export type MongoImportSource = "documents" | "jsonschema";

/** Collections parsed from pasted text: name -> fields. */
export type ParsedCollections = { name: string; columns: Column[] }[];

function parseJsonOrNdjson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Paste documents or upload a file first.");
  try {
    return JSON.parse(trimmed);
  } catch (first) {
    // mongoexport's default output: one JSON document per line.
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length > 1) {
      try {
        return lines.map((l) => JSON.parse(l));
      } catch {
        /* fall through to the original error */
      }
    }
    throw new Error(`Couldn't read the JSON: ${first instanceof Error ? first.message : String(first)}`);
  }
}

/**
 * Sample documents in any of these shapes:
 * - an array of documents (one collection, named `fallbackName`)
 * - NDJSON / mongoexport output (same)
 * - `{ "users": [ … ], "orders": [ … ] }` (one collection per key)
 * - a single document
 */
export function collectionsFromDocuments(text: string, fallbackName: string): ParsedCollections {
  const data = parseJsonOrNdjson(text);
  if (Array.isArray(data)) return [{ name: fallbackName, columns: inferFieldsFromDocuments(data) }];
  if (isPlainObject(data)) {
    const entries = Object.entries(data);
    if (entries.length > 0 && entries.every(([, v]) => Array.isArray(v))) {
      return entries.map(([name, docs]) => ({ name, columns: inferFieldsFromDocuments(docs as unknown[]) }));
    }
    return [{ name: fallbackName, columns: inferFieldsFromDocuments([data]) }];
  }
  throw new Error("Expected documents: a JSON array, NDJSON, or { collection: [documents] }.");
}

/**
 * `$jsonSchema` validators in any of these shapes:
 * - `{ "$jsonSchema": { … } }` or `{ "validator": { "$jsonSchema": { … } } }` (one collection)
 * - a bare schema with `bsonType: "object"` / `properties` (one collection)
 * - `{ "users": <any of the above>, "orders": … }` (one collection per key)
 * - the output of `db.getCollectionInfos()` (an array with `name` and `options.validator`)
 */
export function collectionsFromJsonSchema(text: string, fallbackName: string): ParsedCollections {
  const data = parseJsonOrNdjson(text);
  const unwrap = (value: unknown): JsonSchema | null => {
    if (!isPlainObject(value)) return null;
    if (isPlainObject(value["$jsonSchema"])) return value["$jsonSchema"] as JsonSchema;
    if (isPlainObject(value["validator"])) return unwrap(value["validator"]);
    if (isPlainObject(value["options"])) return unwrap(value["options"]);
    if (value["bsonType"] || value["properties"]) return value as JsonSchema;
    return null;
  };
  if (Array.isArray(data)) {
    const out: ParsedCollections = [];
    for (const info of data) {
      const schema = unwrap(info);
      const name = isPlainObject(info) && typeof info["name"] === "string" ? info["name"] : `${fallbackName}_${out.length + 1}`;
      if (schema) out.push({ name, columns: fieldsFromJsonSchema(schema) });
    }
    if (out.length) return out;
  }
  const single = unwrap(data);
  if (single) return [{ name: fallbackName, columns: fieldsFromJsonSchema(single) }];
  if (isPlainObject(data)) {
    const out = Object.entries(data).flatMap(([name, value]) => {
      const schema = unwrap(value);
      return schema ? [{ name, columns: fieldsFromJsonSchema(schema) }] : [];
    });
    if (out.length) return out;
  }
  throw new Error("No $jsonSchema found. Paste a validator, a schema, or { collection: schema }.");
}

/**
 * Lays the collections out on a grid and links fields whose names make the
 * target obvious (userId -> users._id). Returns diagram data ready to import.
 */
export function collectionsToDiagramData(collections: ParsedCollections): { data: Diagram["data"]; linked: number } {
  const perRow = Math.max(1, Math.ceil(Math.sqrt(collections.length)));
  const columnHeights = new Array<number>(perRow).fill(0);
  const nodes: AppNode[] = collections.map((collection, i) => {
    const col = i % perRow;
    const y = columnHeights[col] ?? 0;
    columnHeights[col] = y + 90 + collection.columns.length * 29 + 60;
    const label = collection.name.trim().replace(/\s+/g, "_") || `collection_${i + 1}`;
    return {
      id: `${label}-${Date.now()}-${i}`,
      type: "table",
      position: { x: col * 380, y },
      data: {
        label,
        color: tableColors[i % tableColors.length] ?? colors.DEFAULT_TABLE_COLOR,
        columns: collection.columns,
        order: i,
      },
    };
  });

  let linked = 0;
  const withRefs = nodes.map((node) => {
    const columns = node.data.columns.map((column) => {
      const suggestion = suggestReference(column, node, nodes);
      if (!suggestion) return column;
      linked++;
      return { ...column, ref: { tableId: suggestion.tableId, columnId: suggestion.columnId } };
    });
    return { ...node, data: { ...node.data, columns } };
  });
  return {
    data: { nodes: withRefs, edges: [], notes: [], zones: [], viewport: { x: 40, y: 40, zoom: 0.8 }, isLocked: false },
    linked,
  };
}
