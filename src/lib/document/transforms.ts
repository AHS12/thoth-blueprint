import { tableColors } from "@/lib/colors";
import { buildSchema } from "@/lib/codegen/core/schema";
import { colors } from "@/lib/constants";
import { type DocumentModel, MONGODB_DOCUMENT_MODEL } from "@/lib/dialects";
import { i18n } from "@/i18n";
import { type AppNode, type Column, type Diagram } from "@/lib/types";
import { fieldPath, insertSubField, isContainerField, normalizeFields, subtreeIds } from "./fields";
import { canHoldReference } from "./references";

/**
 * Modelling helpers that rewrite document collections (MongoDB, Firestore):
 * - embed: a reference becomes an embedded copy of the target's fields;
 * - extract: embedded data becomes its own collection plus a reference;
 * - SQL -> MongoDB: a relational diagram becomes collections with references.
 * All are pure: they return new nodes and leave committing to the caller.
 */

let counter = 0;
const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

/** userId -> user, couponIds -> coupons, author_id -> author. */
export function stripIdSuffix(name: string): string {
  const stripped = name.replace(/(_ids|Ids|IDs)$/, "s").replace(/(_id|Id|ID)$/, "");
  return stripped && stripped !== name ? stripped : `${name}_doc`;
}

const pluralize = (word: string) => (/(s|x|ch|sh)$/i.test(word) ? `${word}es` : /[^aeiou]y$/i.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`);
const singularize = (word: string) => {
  if (/ies$/i.test(word)) return word.replace(/ies$/i, "y");
  if (/(ss|x|ch|sh)es$/i.test(word)) return word.replace(/es$/i, "");
  if (/s$/i.test(word) && !/ss$/i.test(word)) return word.slice(0, -1);
  return word;
};

/** Copies `source`'s top-level fields (with sub-fields) under a new parent, with fresh ids. */
function copyFieldsUnder(source: readonly Column[], parentId: string): Column[] {
  const idMap = new Map(source.map((c) => [c.id, newId("col")]));
  return source.map((c) => {
    const { pk: _pk, ...rest } = c;
    const copy: Column = { ...rest, id: idMap.get(c.id) ?? newId("col") };
    copy.parentId = c.parentId ? (idMap.get(c.parentId) ?? parentId) : parentId;
    return copy;
  });
}

/**
 * Replaces a referencing field with an embedded copy of the target
 * collection's fields: `orders.userId -> users` becomes `orders.user: Object`
 * with users' fields inside; an array of ids becomes an Array of Object.
 */
export function embedReference(
  nodes: readonly AppNode[],
  tableId: string,
  columnId: string,
  model: DocumentModel = MONGODB_DOCUMENT_MODEL,
): { nodes: AppNode[] } | { error: string } {
  const table = nodes.find((n) => n.id === tableId);
  const field = table?.data.columns.find((c) => c.id === columnId);
  if (!table || !field?.ref) return { error: "That field has no reference to embed." };
  const target = nodes.find((n) => n.id === field.ref?.tableId && !n.data.isDeleted);
  if (!target) return { error: "The referenced collection no longer exists." };

  const columns = table.data.columns;
  const siblings = columns.filter((c) => (c.parentId ?? null) === (field.parentId ?? null) && c.id !== field.id);
  let name = stripIdSuffix(field.name);
  while (siblings.some((c) => c.name === name)) name = `${name}_embedded`;

  const container: Column = {
    id: field.id,
    name,
    type: field.type === "Array" ? "Array" : model.containerType,
    nullable: field.nullable ?? true,
    ...(field.type === "Array" ? { itemType: model.containerType } : {}),
    ...(field.parentId ? { parentId: field.parentId } : {}),
    comment: `Embedded copy of ${target.data.label}${field.comment ? `. ${field.comment}` : ""}`,
  };
  // The container keeps the field's id so indexes on it stay attached; its old subtree is replaced.
  const oldSubtree = subtreeIds(columns, field.id);
  oldSubtree.delete(field.id);
  let next = columns.filter((c) => !oldSubtree.has(c.id)).map((c) => (c.id === field.id ? container : c));
  // A key that isn't stored in the document (Firestore's document ID) isn't copied in.
  const copied = model.key.stored ? target.data.columns : target.data.columns.filter((c) => !(c.pk && !c.parentId && c.type === model.key.type));
  for (const copy of copyFieldsUnder(copied, field.id)) {
    next = copy.parentId === field.id ? insertSubField(next, field.id, copy) : [...next, copy];
  }
  next = normalizeFields(next);
  return { nodes: nodes.map((n) => (n.id === table.id ? { ...n, data: { ...n.data, columns: next } } : n)) };
}

/**
 * Moves an embedded Object / Array-of-Object field into its own collection
 * and leaves a reference behind: `orders.items[]` becomes collection
 * `items` and `orders.itemIds: Array<ObjectId> -> items._id`.
 */
export function extractToCollection(
  nodes: readonly AppNode[],
  tableId: string,
  columnId: string,
  model: DocumentModel = MONGODB_DOCUMENT_MODEL,
): { nodes: AppNode[]; newTableId: string } | { error: string } {
  const table = nodes.find((n) => n.id === tableId);
  const field = table?.data.columns.find((c) => c.id === columnId);
  if (!table || !field || !isContainerField(field)) {
    return { error: `Only ${model.containerType} or Array-of-${model.containerType} fields can be extracted.` };
  }

  const columns = table.data.columns;
  const subtree = subtreeIds(columns, field.id);
  subtree.delete(field.id);
  const inner = columns.filter((c) => subtree.has(c.id));

  const labels = new Set(nodes.filter((n) => !n.data.isDeleted).map((n) => n.data.label.toLowerCase()));
  let label = field.type === "Array" ? field.name : pluralize(field.name);
  if (labels.has(label.toLowerCase())) label = `${table.data.label}_${label}`;
  for (let i = 2; labels.has(label.toLowerCase()); i++) label = `${table.data.label}_${field.name}_${i}`;

  // Sub-fields move up one level and become the new collection's top-level fields.
  const idMap = new Map(inner.map((c) => [c.id, newId("col")]));
  const moved: Column[] = inner.map((c) => {
    const copy: Column = { ...c, id: idMap.get(c.id) ?? newId("col") };
    if (c.parentId === field.id) delete copy.parentId;
    else if (c.parentId) copy.parentId = idMap.get(c.parentId) ?? c.parentId;
    return copy;
  });
  const keyName = model.key.name;
  // Firestore's document ID can't be a stored field: a moved `id` field stays an ordinary field.
  const hasId = model.key.stored && moved.some((c) => !c.parentId && c.name === keyName);
  const idColumn: Column = { id: newId("col"), name: keyName, type: model.key.type, pk: true, nullable: false };
  const newColumns = normalizeFields(hasId ? moved.map((c) => (!c.parentId && c.name === keyName ? { ...c, pk: true, nullable: false } : c)) : [idColumn, ...moved]);
  const key = newColumns.find((c) => c.pk && !c.parentId) ?? idColumn;

  const newTableId = `${label}-${Date.now()}`;
  const newTable: AppNode = {
    id: newTableId,
    type: "table",
    position: { x: table.position.x + 360, y: table.position.y + 40 },
    data: {
      label,
      color: tableColors[nodes.length % tableColors.length] ?? colors.DEFAULT_TABLE_COLOR,
      columns: newColumns,
      order: nodes.filter((n) => n.type === "table").length,
      comment: `Extracted from ${table.data.label}.${fieldPath(columns, field.id)}`,
    },
  };

  const singular = singularize(field.name);
  const refName = field.type === "Array" ? `${singular}Ids` : `${singular}Id`;
  const defaultRefType = model.referenceTypes[0] ?? "String";
  const keyType = key.type !== defaultRefType && model.referenceTypes.includes(key.type) ? key.type : defaultRefType;
  const reference: Column = {
    id: field.id,
    name: refName,
    type: field.type === "Array" ? "Array" : keyType,
    ...(field.type === "Array" ? { itemType: keyType } : {}),
    nullable: field.nullable ?? true,
    ...(field.parentId ? { parentId: field.parentId } : {}),
    ref: { tableId: newTableId, columnId: key.id },
  };
  const sourceColumns = columns.filter((c) => !subtree.has(c.id)).map((c) => (c.id === field.id ? reference : c));
  // Indexes that covered moved sub-fields can't stay on the source collection.
  const indices = (table.data.indices ?? [])
    .map((index) => ({ ...index, columns: index.columns.filter((id) => !subtree.has(id)) }))
    .filter((index) => index.columns.length > 0);
  const updatedSource: AppNode = {
    ...table,
    data: { ...table.data, columns: sourceColumns, ...(indices.length ? { indices } : {}) },
  };
  if (!indices.length) delete updatedSource.data.indices;

  return { nodes: [...nodes.map((n) => (n.id === table.id ? updatedSource : n)), newTable], newTableId };
}

// ---- SQL -> MongoDB ----------------------------------------------------------

/** BSON type for a SQL column type, by its base name. */
export function bsonTypeForSql(sqlType: string, column?: Pick<Column, "length">): string {
  const t = sqlType.toUpperCase().replace(/\(.*\)/, "").trim();
  if (/^(TINYINT)$/.test(t) && column?.length === 1) return "Boolean";
  if (/^(BIGINT|BIGSERIAL|INT8)$/.test(t)) return "Int64";
  if (/^(INT|INTEGER|SMALLINT|TINYINT|MEDIUMINT|SERIAL|SMALLSERIAL|INT2|INT4|YEAR)$/.test(t)) return "Int32";
  if (/^(DECIMAL|NUMERIC|MONEY|SMALLMONEY)$/.test(t)) return "Decimal128";
  if (/^(FLOAT|DOUBLE|DOUBLE PRECISION|REAL)$/.test(t)) return "Double";
  if (/^(BOOL|BOOLEAN|BIT)$/.test(t)) return "Boolean";
  if (/^(DATE|DATETIME|DATETIME2|SMALLDATETIME|DATETIMEOFFSET|TIMESTAMP|TIMESTAMPTZ|TIME|TIMETZ)$/.test(t)) return "Date";
  if (/^(UUID|UNIQUEIDENTIFIER)$/.test(t)) return "UUID";
  if (/^(JSON|JSONB)$/.test(t)) return "Mixed";
  if (/(BLOB|BINARY|VARBINARY|BYTEA|IMAGE)/.test(t)) return "Binary";
  if (/^(POINT|GEOGRAPHY|GEOMETRY)$/.test(t)) return "Point";
  return "String";
}

/**
 * A MongoDB version of a SQL diagram: tables become collections, a
 * single-column primary key becomes `_id`, and every foreign key becomes a
 * reference on the column that holds it. Embedding is left to the user
 * ("Convert to embedded" on any reference).
 */
export function sqlDiagramToMongo(diagram: Diagram): { data: Diagram["data"]; references: number; notes: string[] } {
  const tables = (diagram.data.nodes ?? []).filter((n) => n.type === "table" && !n.data.isDeleted);
  /** Old column id -> new column id, per table, for the key that became _id. */
  const keyIds = new Map<string, string>();
  const converted = tables.map((original) => {
    let table = original;
    const pkColumns = table.data.columns.filter((c) => c.pk);
    const single = pkColumns.length === 1 ? pkColumns[0] : undefined;
    const columns: Column[] = table.data.columns.map((c) => {
      const base: Column = { id: c.id, name: c.name, type: bsonTypeForSql(c.type, c), nullable: c.nullable ?? true };
      if (c.isUnique) base.isUnique = true;
      if (c.comment) base.comment = c.comment;
      if (c.enumValues) {
        base.enumValues = c.enumValues;
        base.type = "String";
      }
      if (c.defaultValue !== undefined && c.defaultValue !== null && !/^(CURRENT_TIMESTAMP|NOW\(\))$/i.test(String(c.defaultValue))) {
        base.defaultValue = c.defaultValue;
      }
      return base;
    });
    if (single) {
      const key = columns.find((c) => c.id === single.id);
      if (key) {
        key.name = "_id";
        key.pk = true;
        key.nullable = false;
        // Integer keys usually become ObjectIds in MongoDB; UUID and string keys keep their type.
        if (key.type !== "UUID" && key.type !== "String") key.type = "ObjectId";
        keyIds.set(table.id, key.id);
      }
    } else {
      const id: Column = { id: newId("col"), name: "_id", type: "ObjectId", pk: true, nullable: false };
      columns.unshift(id);
      keyIds.set(table.id, id.id);
      if (pkColumns.length > 1) {
        // A composite key survives as a unique index on its columns.
        const compositeIndex = { id: newId("idx"), name: `${table.data.label}_pk`, columns: pkColumns.map((c) => c.id), isUnique: true, type: "UNIQUE" as const };
        table = { ...table, data: { ...table.data, indices: [...(table.data.indices ?? []), compositeIndex] } };
      }
    }
    const indices = (table.data.indices ?? [])
      .filter((index) => index.columns.every((id) => columns.some((c) => c.id === id)))
      .map((index) => ({ ...index, type: index.isUnique || index.type === "UNIQUE" ? ("UNIQUE" as const) : ("INDEX" as const) }));
    const data: AppNode["data"] = {
      label: table.data.label,
      columns,
      ...(table.data.color ? { color: table.data.color } : {}),
      ...(table.data.comment ? { comment: table.data.comment } : {}),
      ...(table.data.order !== undefined ? { order: table.data.order } : {}),
      ...(indices.length ? { indices } : {}),
    };
    return { ...table, data } as AppNode;
  });

  const byId = new Map(converted.map((t) => [t.id, t]));
  const originals = new Map(tables.map((t) => [t.id, t]));
  let references = 0;
  let compositeSkipped = 0;
  let sharedKeySkipped = 0;
  // Importers store a relationship's columns by name, the canvas by handle: the resolver reads both,
  // and knows which end holds the key. Column names are the originals (a key is now called _id).
  for (const fk of buildSchema({ ...diagram, data: { ...diagram.data, nodes: tables } }).foreignKeys) {
    if (fk.columns.length !== 1) {
      // One field can't point at several: the columns stay as plain fields.
      compositeSkipped++;
      continue;
    }
    const holderColumnId = originals.get(fk.tableId)?.data.columns.find((c) => c.name.trim() === fk.columns[0])?.id;
    const target = byId.get(fk.refTableId);
    const keyId = keyIds.get(fk.refTableId);
    const column = byId.get(fk.tableId)?.data.columns.find((c) => c.id === holderColumnId);
    if (!target || !keyId || !column) continue;
    if (column.pk) {
      // The table shares its parent's key: both documents have the same _id, and _id can't be a reference.
      sharedKeySkipped++;
      continue;
    }
    const key = target.data.columns.find((c) => c.id === keyId);
    column.type = key?.type === "UUID" || key?.type === "String" ? key.type : "ObjectId";
    if (!canHoldReference(column)) continue;
    column.ref = { tableId: target.id, columnId: keyId };
    references++;
  }
  return {
    data: {
      nodes: converted,
      edges: [],
      notes: diagram.data.notes ?? [],
      zones: diagram.data.zones ?? [],
      drawings: diagram.data.drawings ?? [],
      viewport: diagram.data.viewport,
      isLocked: false,
    },
    references,
    notes: [
      ...(compositeSkipped ? [i18n.t("document:toMongo.compositeSkipped", { count: compositeSkipped })] : []),
      ...(sharedKeySkipped ? [i18n.t("document:toMongo.sharedKeySkipped", { count: sharedKeySkipped })] : []),
    ],
  };
}

// ---- MongoDB / SQL -> Firestore ------------------------------------------------

const FIRESTORE_FOR_BSON: Record<string, string> = {
  String: "String",
  Int32: "Integer",
  Int64: "Integer",
  Double: "Double",
  Decimal128: "Double",
  Boolean: "Boolean",
  Date: "Timestamp",
  Timestamp: "Timestamp",
  Binary: "Bytes",
  Object: "Map",
  Array: "Array",
  Point: "GeoPoint",
  UUID: "String",
  ObjectId: "String",
  Mixed: "String",
};

/** Firestore type for a BSON type; a referencing id becomes a Reference. */
function firestoreTypeForBson(type: string, isReference: boolean): string {
  if (isReference && (type === "ObjectId" || type === "UUID" || type === "String")) return "Reference";
  return FIRESTORE_FOR_BSON[type] ?? "String";
}

/**
 * A Firestore version of a MongoDB diagram: `_id` becomes the document ID
 * (keeping its column id, so references still point at it), Object becomes
 * Map, references to a collection's key become Reference fields, and
 * unique indexes become ordinary ones (Firestore has no unique constraints).
 */
export function mongoDiagramToFirestore(diagram: Diagram): { data: Diagram["data"]; references: number; notes: string[] } {
  const tables = (diagram.data.nodes ?? []).filter((n) => n.type === "table" && !n.data.isDeleted);
  const keyIds = new Map<string, string>();
  for (const table of tables) {
    const key = table.data.columns.find((c) => c.pk && !c.parentId) ?? table.data.columns.find((c) => c.name === "_id" && !c.parentId);
    if (key) keyIds.set(table.id, key.id);
  }
  let lossyDecimals = 0;
  let mixed = 0;
  let uniqueDropped = 0;
  let references = 0;

  const converted = tables.map((table) => {
    const keyId = keyIds.get(table.id);
    const columns: Column[] = table.data.columns.map((c) => {
      if (c.id === keyId) return { id: c.id, name: "id", type: "DocumentId", pk: true, nullable: false };
      const pointsAtKey = !!c.ref && keyIds.get(c.ref.tableId) === c.ref.columnId;
      if (c.type === "Decimal128" || c.itemType === "Decimal128") lossyDecimals++;
      if (c.type === "Mixed" || c.itemType === "Mixed") mixed++;
      const next: Column = { ...c, type: firestoreTypeForBson(c.type, pointsAtKey && c.type !== "Array"), pk: false };
      if (c.type === "Array") {
        next.itemType = firestoreTypeForBson(c.itemType ?? "String", pointsAtKey);
        // Arrays can't directly hold arrays in Firestore.
        if (next.itemType === "Array") next.itemType = "String";
      } else {
        delete next.itemType;
      }
      if (c.isUnique) {
        delete next.isUnique;
        uniqueDropped++;
      }
      if (c.type === "Decimal128") next.comment = c.comment ? `${c.comment} (was Decimal128)` : "Was Decimal128: Firestore stores doubles.";
      if (next.ref) references++;
      return next;
    });
    const indices = (table.data.indices ?? []).map((index) => {
      const { isUnique: _u, ...rest } = index;
      return { ...rest, type: "INDEX" as const };
    });
    const data: AppNode["data"] = { ...table.data, columns: normalizeFields(columns) };
    if (indices.length) data.indices = indices;
    else delete data.indices;
    delete data.renderHints;
    return { ...table, data } as AppNode;
  });

  const notes: string[] = [];
  if (lossyDecimals) notes.push(i18n.t("document:toFirestore.lossyDecimals", { count: lossyDecimals }));
  if (mixed) notes.push(i18n.t("document:toFirestore.mixed", { count: mixed }));
  if (uniqueDropped) notes.push(i18n.t("document:toFirestore.uniqueDropped", { count: uniqueDropped }));
  return {
    data: {
      nodes: converted,
      edges: [],
      notes: diagram.data.notes ?? [],
      zones: diagram.data.zones ?? [],
      drawings: diagram.data.drawings ?? [],
      viewport: diagram.data.viewport,
      isLocked: false,
    },
    references,
    notes,
  };
}

/** SQL -> Firestore: the SQL -> MongoDB conversion followed by MongoDB -> Firestore. */
export function sqlDiagramToFirestore(diagram: Diagram): { data: Diagram["data"]; references: number; notes: string[] } {
  const mongo = sqlDiagramToMongo(diagram);
  const firestore = mongoDiagramToFirestore({ ...diagram, dbType: "mongodb", data: mongo.data });
  return { ...firestore, notes: [...mongo.notes, ...firestore.notes] };
}
