import { tableColors } from "@/lib/colors";
import { colors } from "@/lib/constants";
import { FIRESTORE_DOCUMENT_MODEL } from "@/lib/dialects";
import { type AppNode, type Column, type Diagram, type FirestoreIndexFieldMode, type Index } from "@/lib/types";
import { normalizeFields } from "./fields";
import { REQUIRED_THRESHOLD } from "./inferSchema";
import { primaryKeyColumn, suggestReference } from "./references";
import { defaultDocParam } from "./subcollections";

/**
 * Builds Firestore collections, in the browser, from:
 * - exported documents (with subcollections), or
 * - a `firestore.indexes.json` file.
 */

type FsType =
  | "String" | "Integer" | "Double" | "Boolean" | "Timestamp" | "GeoPoint"
  | "Reference" | "Bytes" | "Map" | "Array" | "Null" | "Vector";

const MAX_DEPTH = 8;
const MAX_FIELDS_PER_COLLECTION = 600;
const SUBCOLLECTIONS_KEY = "__collections__";

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

let idCounter = 0;
const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;

/** The collection a reference value points at: `users/abc` -> users, `users/abc/orders/x` -> orders. */
function referencedCollection(path: string): string | undefined {
  const segments = path.replace(/^\/+/, "").replace(/^projects\/[^/]+\/databases\/[^/]+\/documents\//, "").split("/").filter(Boolean);
  if (segments.length < 2 || segments.length % 2 !== 0) return undefined;
  return segments[segments.length - 2];
}

/** The path inside a reference value, in the encodings export tools use. */
function referencePath(value: Record<string, unknown>): string | undefined {
  const path = value["_path"];
  if (isPlainObject(path) && Array.isArray(path["segments"])) return (path["segments"] as unknown[]).map(String).join("/");
  if (typeof value["path"] === "string" && Object.keys(value).length <= 3) return value["path"];
  if (typeof value["__ref__"] === "string") return value["__ref__"];
  if (typeof value["referenceValue"] === "string") return value["referenceValue"];
  return undefined;
}

interface Observed {
  type: FsType;
  /** For references: the collection the value points at. */
  target?: string | undefined;
}

/** Firestore type of a value as written by the Admin SDK, REST API or common export tools. */
export function firestoreTypeOf(value: unknown): Observed {
  if (value === null || value === undefined) return { type: "Null" };
  if (typeof value === "boolean") return { type: "Boolean" };
  if (typeof value === "number") return { type: Number.isInteger(value) ? "Integer" : "Double" };
  if (typeof value === "string") return { type: "String" };
  if (Array.isArray(value)) return { type: "Array" };
  if (!isPlainObject(value)) return { type: "Null" };

  // Tagged values: { "__datatype__": "timestamp", "value": … } (firestore-export-import and similar).
  const tag = value["__datatype__"];
  if (typeof tag === "string") {
    switch (tag.toLowerCase()) {
      case "timestamp": return { type: "Timestamp" };
      case "geopoint": return { type: "GeoPoint" };
      case "documentreference":
      case "documentreferencefield": {
        const inner = value["value"];
        const path = typeof inner === "string" ? inner : isPlainObject(inner) ? referencePath(inner) : undefined;
        return { type: "Reference", target: path ? referencedCollection(path) : undefined };
      }
      case "bytes": return { type: "Bytes" };
      case "vector": return { type: "Vector" };
      default: break;
    }
  }
  // REST API values: { "timestampValue": … }, { "mapValue": { "fields": … } }, …
  const keys = Object.keys(value);
  if (keys.length === 1) {
    switch (keys[0]) {
      case "timestampValue": return { type: "Timestamp" };
      case "geoPointValue": return { type: "GeoPoint" };
      case "referenceValue": return { type: "Reference", target: referencedCollection(String(value["referenceValue"])) };
      case "bytesValue": return { type: "Bytes" };
      case "integerValue": return { type: "Integer" };
      case "doubleValue": return { type: "Double" };
      case "booleanValue": return { type: "Boolean" };
      case "stringValue": return { type: "String" };
      case "nullValue": return { type: "Null" };
      case "arrayValue": return { type: "Array" };
      case "mapValue": return { type: "Map" };
      default: break;
    }
  }
  // Admin SDK JSON.stringify: Timestamp {_seconds,_nanoseconds}, GeoPoint {_latitude,_longitude}.
  const has = (...names: string[]) => names.every((n) => n in value) && keys.length === names.length;
  if (has("_seconds", "_nanoseconds") || has("seconds", "nanoseconds")) return { type: "Timestamp" };
  if (has("_latitude", "_longitude") || has("latitude", "longitude")) return { type: "GeoPoint" };
  const path = referencePath(value);
  if (path && ("_path" in value || "__ref__" in value)) return { type: "Reference", target: referencedCollection(path) };
  if (value["type"] === "Buffer" && Array.isArray(value["data"])) return { type: "Bytes" };
  return { type: "Map" };
}

/** REST API maps and arrays wrap their contents; plain exports don't. */
function unwrapMap(value: Record<string, unknown>): Record<string, unknown> {
  const map = value["mapValue"];
  if (isPlainObject(map) && Object.keys(value).length === 1) return isPlainObject(map["fields"]) ? map["fields"] : {};
  if (isPlainObject(value["fields"]) && Object.keys(value).length <= 4 && "name" in value) return value["fields"];
  return value;
}

function unwrapArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (isPlainObject(value) && isPlainObject(value["arrayValue"])) {
    const values = value["arrayValue"]["values"];
    return Array.isArray(values) ? values : [];
  }
  return [];
}

function mergeType(a: FsType | undefined, b: FsType): FsType {
  if (!a || a === b) return b;
  if (b === "Null") return a;
  if (a === "Null") return b;
  if ((a === "Integer" && b === "Double") || (a === "Double" && b === "Integer")) return "Double";
  // Firestore has no "any" type: a field seen with unrelated types is documented as a String.
  return "String";
}

interface FieldStats {
  name: string;
  type?: FsType;
  itemType?: FsType;
  target?: string | undefined;
  present: number;
  nonNull: number;
  objects: number;
  children: Map<string, FieldStats>;
}

const newStats = (name: string): FieldStats => ({ name, present: 0, nonNull: 0, objects: 0, children: new Map() });

function observeMap(target: FieldStats, doc: Record<string, unknown>, depth: number) {
  target.objects += 1;
  for (const [key, raw] of Object.entries(doc)) {
    if (key === SUBCOLLECTIONS_KEY) continue;
    let stats = target.children.get(key);
    if (!stats) {
      if (target.children.size >= MAX_FIELDS_PER_COLLECTION) continue;
      stats = newStats(key);
      target.children.set(key, stats);
    }
    observeValue(stats, raw, depth);
  }
}

function observeValue(stats: FieldStats, value: unknown, depth: number) {
  stats.present += 1;
  const observed = firestoreTypeOf(value);
  if (observed.type !== "Null") stats.nonNull += 1;
  stats.type = mergeType(stats.type, observed.type);
  if (observed.target) stats.target = observed.target;
  if (depth >= MAX_DEPTH) return;
  if (observed.type === "Map" && isPlainObject(value)) observeMap(stats, unwrapMap(value), depth + 1);
  if (observed.type === "Array") {
    for (const item of unwrapArray(value)) {
      const itemObserved = firestoreTypeOf(item);
      if (itemObserved.type === "Null") continue;
      // Arrays can't directly hold arrays in Firestore.
      const itemType = itemObserved.type === "Array" ? "String" : itemObserved.type;
      stats.itemType = mergeType(stats.itemType, itemType);
      if (itemObserved.target) stats.target = itemObserved.target;
      if (itemType === "Map" && isPlainObject(item)) observeMap(stats, unwrapMap(item), depth + 1);
    }
  }
}

/** A parsed collection, with where it lives and what its Reference fields point at. */
export interface ParsedFirestoreCollection {
  /** Path key without document ids: `users`, `users/orders`. */
  key: string;
  name: string;
  /** Key of the parent collection for a subcollection. */
  parentKey?: string | undefined;
  columns: Column[];
  /** Column id -> name of the collection a Reference field points at. */
  referenceTargets: Map<string, string>;
  indices?: Index[] | undefined;
  isCollectionGroup?: boolean | undefined;
}

function keyColumn(): Column {
  const key = FIRESTORE_DOCUMENT_MODEL.key;
  return { id: newId("col"), name: key.name, type: key.type, pk: true, nullable: false };
}

function statsToColumns(parent: FieldStats, parentId: string | undefined, out: Column[], targets: Map<string, string>) {
  for (const stats of parent.children.values()) {
    const type: FsType = !stats.type || stats.type === "Null" ? "String" : stats.type;
    const share = parent.objects > 0 ? stats.nonNull / parent.objects : 0;
    const column: Column = { id: newId("col"), name: stats.name, type, nullable: share < REQUIRED_THRESHOLD };
    if (parentId) column.parentId = parentId;
    if (type === "Array") column.itemType = !stats.itemType || stats.itemType === "Null" ? "String" : stats.itemType;
    if (stats.target && (type === "Reference" || column.itemType === "Reference")) targets.set(column.id, stats.target);
    out.push(column);
    const holdsMaps = type === "Map" || (type === "Array" && column.itemType === "Map");
    if (holdsMaps && stats.children.size > 0) statsToColumns(stats, column.id, out, targets);
  }
}

/** Documents of one collection, as an array or a map of document id -> document. */
function documentsOf(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.filter(isPlainObject);
  if (isPlainObject(value)) return Object.values(value).filter(isPlainObject);
  return [];
}

/**
 * Collections from exported documents. Accepted shapes:
 * - `{ "users": { "<docId>": { … } } }` or `{ "users": [ { … } ] }`
 * - `{ "__collections__": { "users": { "<docId>": { …, "__collections__": { "orders": … } } } } }`
 * - an array of documents (one collection, named `fallbackName`)
 */
export function firestoreCollectionsFromDocuments(text: string, fallbackName: string): ParsedFirestoreCollection[] {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Paste documents or upload a file first.");
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch (error) {
    throw new Error(`Couldn't read the JSON: ${error instanceof Error ? error.message : String(error)}`);
  }

  const stats = new Map<string, { name: string; parentKey?: string | undefined; root: FieldStats }>();
  const visitCollection = (name: string, value: unknown, parentKey: string | undefined, depth: number) => {
    const key = parentKey ? `${parentKey}/${name}` : name;
    let entry = stats.get(key);
    if (!entry) {
      entry = { name, parentKey, root: newStats("") };
      stats.set(key, entry);
    }
    for (const doc of documentsOf(value)) {
      const fields = unwrapMap(doc);
      observeMap(entry.root, fields, 0);
      const nested = doc[SUBCOLLECTIONS_KEY];
      if (isPlainObject(nested) && depth < MAX_DEPTH) {
        for (const [childName, childValue] of Object.entries(nested)) visitCollection(childName, childValue, key, depth + 1);
      }
    }
  };

  if (Array.isArray(data)) {
    visitCollection(fallbackName, data, undefined, 0);
  } else if (isPlainObject(data)) {
    const top = isPlainObject(data[SUBCOLLECTIONS_KEY]) ? data[SUBCOLLECTIONS_KEY] : data;
    const entries = Object.entries(top);
    const looksLikeCollections = entries.length > 0 && entries.every(([, v]) => Array.isArray(v) || (isPlainObject(v) && Object.values(v).every(isPlainObject)));
    if (looksLikeCollections) for (const [name, value] of entries) visitCollection(name, value, undefined, 0);
    else visitCollection(fallbackName, [data], undefined, 0);
  } else {
    throw new Error("Expected documents: { collection: { docId: document } }, { collection: [documents] } or an array.");
  }

  return [...stats.entries()].map(([key, entry]) => {
    const columns: Column[] = [keyColumn()];
    const referenceTargets = new Map<string, string>();
    statsToColumns(entry.root, undefined, columns, referenceTargets);
    return { key, name: entry.name, parentKey: entry.parentKey, columns: normalizeFields(columns), referenceTargets };
  });
}

// ---- firestore.indexes.json ----------------------------------------------------

interface IndexField {
  fieldPath?: string;
  order?: string;
  arrayConfig?: string;
  vectorConfig?: unknown;
}

/** Finds or creates the (possibly nested) field at a dotted path. Returns its id. */
function ensureFieldPath(columns: Column[], path: string, leafType: string): string {
  const parts = path.split(".").filter(Boolean);
  let parentId: string | undefined;
  let id = "";
  parts.forEach((part, i) => {
    const isLeaf = i === parts.length - 1;
    const existing = columns.find((c) => c.name === part && (c.parentId ?? undefined) === parentId);
    if (existing) {
      id = existing.id;
    } else {
      const column: Column = { id: newId("col"), name: part, type: isLeaf ? leafType : "Map", nullable: true };
      if (parentId) column.parentId = parentId;
      columns.push(column);
      id = column.id;
    }
    parentId = id;
  });
  return id;
}

/**
 * Collections from a `firestore.indexes.json` file: each `collectionGroup`
 * becomes a collection holding the indexed fields, with its composite indexes.
 */
export function firestoreCollectionsFromIndexes(text: string): ParsedFirestoreCollection[] {
  let data: unknown;
  try {
    data = JSON.parse(text.trim());
  } catch (error) {
    throw new Error(`Couldn't read the JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const indexes = isPlainObject(data) && Array.isArray(data["indexes"]) ? data["indexes"] : Array.isArray(data) ? data : null;
  if (!indexes) throw new Error('No "indexes" found. Paste the contents of firestore.indexes.json.');

  const byName = new Map<string, ParsedFirestoreCollection>();
  const collectionFor = (name: string) => {
    let entry = byName.get(name);
    if (!entry) {
      entry = { key: name, name, columns: [keyColumn()], referenceTargets: new Map(), indices: [] };
      byName.set(name, entry);
    }
    return entry;
  };

  indexes.forEach((raw, n) => {
    if (!isPlainObject(raw) || typeof raw["collectionGroup"] !== "string") return;
    const entry = collectionFor(raw["collectionGroup"]);
    const fields = Array.isArray(raw["fields"]) ? (raw["fields"] as IndexField[]) : [];
    const columnIds: string[] = [];
    const fieldModes: Record<string, FirestoreIndexFieldMode> = {};
    for (const field of fields) {
      if (!field.fieldPath || field.vectorConfig) continue;
      const contains = field.arrayConfig === "CONTAINS";
      const id = field.fieldPath === "__name__"
        ? (entry.columns.find((c) => c.pk)?.id ?? "")
        : ensureFieldPath(entry.columns, field.fieldPath, contains ? "Array" : "String");
      if (!id) continue;
      if (contains) {
        const column = entry.columns.find((c) => c.id === id);
        if (column && column.type === "Array" && !column.itemType) column.itemType = "String";
        fieldModes[id] = "CONTAINS";
      } else if (field.order === "DESCENDING") {
        fieldModes[id] = "DESCENDING";
      }
      columnIds.push(id);
    }
    if (!columnIds.length) return;
    const scope = raw["queryScope"] === "COLLECTION_GROUP" ? "COLLECTION_GROUP" : "COLLECTION";
    if (scope === "COLLECTION_GROUP") entry.isCollectionGroup = true;
    entry.indices?.push({
      id: newId("idx"),
      name: `${entry.name}_idx_${n + 1}`,
      columns: columnIds,
      type: "INDEX",
      queryScope: scope,
      ...(Object.keys(fieldModes).length ? { fieldModes } : {}),
    });
  });
  if (byName.size === 0) throw new Error("The file has no composite indexes.");
  return [...byName.values()].map((entry) => ({ ...entry, columns: normalizeFields(entry.columns) }));
}

/**
 * Lays collections out (subcollections to the right of their parent), links
 * parents, points Reference fields at the collections their values named, and
 * links fields named like `userId` to a matching collection.
 */
export function firestoreCollectionsToDiagramData(collections: readonly ParsedFirestoreCollection[]): { data: Diagram["data"]; linked: number } {
  const depthOf = (c: ParsedFirestoreCollection) => (c.parentKey ? c.key.split("/").length - 1 : 0);
  const rows = new Map<number, number>();
  const ids = new Map<string, string>();
  const nodes: AppNode[] = collections.map((collection, i) => {
    const depth = depthOf(collection);
    const y = rows.get(depth) ?? 0;
    rows.set(depth, y + 90 + collection.columns.length * 29 + 60);
    const label = collection.name.trim().replace(/\s+/g, "_") || `collection_${i + 1}`;
    const id = `${label}-${Date.now()}-${i}`;
    ids.set(collection.key, id);
    return {
      id,
      type: "table",
      position: { x: depth * 400, y },
      data: {
        label,
        color: tableColors[i % tableColors.length] ?? colors.DEFAULT_TABLE_COLOR,
        columns: collection.columns,
        order: i,
        ...(collection.indices?.length ? { indices: collection.indices } : {}),
        ...(collection.isCollectionGroup ? { isCollectionGroup: true } : {}),
      },
    };
  });

  collections.forEach((collection, i) => {
    const node = nodes[i];
    const parentId = collection.parentKey ? ids.get(collection.parentKey) : undefined;
    const parent = parentId ? nodes.find((n) => n.id === parentId) : undefined;
    if (node && parent) {
      node.data.parentCollectionId = parent.id;
      node.data.parentDocParam = defaultDocParam(parent.data.label);
    }
  });

  // A collection name can repeat under different parents; the root one wins for references.
  const byName = new Map<string, AppNode>();
  [...nodes].reverse().forEach((n) => byName.set(n.data.label, n));
  for (const n of nodes) if (!n.data.parentCollectionId) byName.set(n.data.label, n);

  let linked = 0;
  const withRefs = nodes.map((node, i) => {
    const targets = collections[i]?.referenceTargets ?? new Map<string, string>();
    const columns = node.data.columns.map((column) => {
      const explicit = targets.get(column.id);
      const target = explicit ? byName.get(explicit) : undefined;
      const key = target ? primaryKeyColumn(target) : undefined;
      if (target && key) {
        linked++;
        return { ...column, ref: { tableId: target.id, columnId: key.id } };
      }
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
