import { type Column, type DatabaseType } from "./types";

/** Export formats offered in the Export dialog. */
export type ExportFormatId =
  | "json" | "svg" | "png" | "sql" | "dbml" | "mermaid"
  | "mongosh" | "jsonschema" | "mongoose"
  | "firestoreIndexes" | "firestoreRules"
  | "pbSchema" | "pbMigration" | "pbTypes"
  | "supabaseMigration" | "supabaseTypes";

/**
 * How a document database (MongoDB, Firestore) shapes its documents. Shared
 * document helpers read these instead of MongoDB literals.
 */
export interface DocumentModel {
  /**
   * The key every document has. MongoDB's `_id` is stored in the document;
   * Firestore's document ID is a path segment, so it is shown but never
   * written into document contents and can't be renamed, retyped or deleted.
   */
  key: { name: string; type: string; stored: boolean };
  /** Type of a field that holds sub-fields: "Object" (MongoDB) or "Map" (Firestore). */
  containerType: string;
  /** Scalar types a referencing field may have; the first is the default. */
  referenceTypes: readonly string[];
  /** Types an Array field's elements can have. */
  arrayItemTypes: readonly string[];
  /** Collections can live under a document of another collection (Firestore). */
  subcollections: boolean;
  /** Index field modes and query scope (Firestore composite indexes). */
  indexFieldModes: boolean;
}

/**
 * What a diagram dialect supports. Features are switched on and off from here
 * instead of new `dbType === "..."` checks spread across components.
 */
export interface DialectCapabilities {
  /** Singular noun for a node holding fields: "table" or "collection". */
  entityNoun: "table" | "collection";
  /** Singular noun for a row of a table node: "column" or "field". */
  fieldNoun: "column" | "field";
  /** Relationships can be drawn by dragging between columns, with a type picker. */
  manualRelationships: boolean;
  /** SQL column options: length, unsigned, charset, collation, auto-increment, generated. */
  sqlColumnOptions: boolean;
  /** Index types offered in the index editor. */
  indexTypes: readonly ("INDEX" | "UNIQUE" | "FULLTEXT" | "SPATIAL")[];
  /** Export formats shown in the Export dialog. */
  exportFormats: readonly ExportFormatId[];
  /** The "Models and migrations" code generators apply. */
  frameworkCodegen: boolean;
  /** SQL DDL can be pasted or uploaded in the Import dialog. */
  ddlImport: boolean;
  /** Sample documents and $jsonSchema validators can be imported (MongoDB). */
  documentImport: boolean;
  /** Which document import sources the Import dialog offers. */
  documentImportSources?: readonly ("documents" | "jsonschema" | "firestoreIndexes" | "pbSchema")[] | undefined;
  /** Primary key field every new entity starts with, if the dialect has a fixed one. */
  defaultPrimaryKey?: { name: string; type: string } | undefined;
  /** Object and Array-of-Object fields can hold sub-fields. */
  nestedFields: boolean;
  /** Fields own references (`column.ref`); relationship edges are derived from them. */
  fieldReferences: boolean;
  /** Type given to a newly added field; the first type in the list when unset. */
  defaultFieldType?: string | undefined;
  /** Document databases: key, container and reference types. */
  document?: DocumentModel | undefined;
  /**
   * Fields the platform marks as system (PocketBase's `id` and auth fields)
   * can't be renamed, retyped or deleted.
   */
  systemFields?: boolean | undefined;
}

export const MONGODB_DOCUMENT_MODEL: DocumentModel = {
  key: { name: "_id", type: "ObjectId", stored: true },
  containerType: "Object",
  referenceTypes: ["ObjectId", "UUID", "String"],
  arrayItemTypes: [
    "ObjectId", "UUID", "String", "Int32", "Int64", "Double", "Decimal128",
    "Boolean", "Date", "Timestamp", "Binary", "Object", "Point", "Mixed",
  ],
  subcollections: false,
  indexFieldModes: false,
};

export const FIRESTORE_DOCUMENT_MODEL: DocumentModel = {
  key: { name: "id", type: "DocumentId", stored: false },
  containerType: "Map",
  referenceTypes: ["Reference", "String"],
  // Firestore arrays can't directly contain arrays.
  arrayItemTypes: ["String", "Integer", "Double", "Boolean", "Timestamp", "GeoPoint", "Reference", "Bytes", "Map", "Null"],
  subcollections: true,
  indexFieldModes: true,
};

const SQL_DIALECT: DialectCapabilities = {
  entityNoun: "table",
  fieldNoun: "column",
  manualRelationships: true,
  sqlColumnOptions: true,
  indexTypes: ["INDEX", "UNIQUE", "FULLTEXT", "SPATIAL"],
  exportFormats: ["json", "svg", "png", "sql", "dbml", "mermaid"],
  frameworkCodegen: true,
  ddlImport: true,
  documentImport: false,
  nestedFields: false,
  fieldReferences: false,
};

/**
 * PocketBase: collections of typed fields stored in SQLite, described and
 * imported as JSON. A relation field holds ids of another collection's records,
 * so like MongoDB the reference belongs to the field and edges are derived.
 */
const POCKETBASE_DIALECT: DialectCapabilities = {
  entityNoun: "collection",
  fieldNoun: "field",
  manualRelationships: false,
  sqlColumnOptions: false,
  indexTypes: ["INDEX", "UNIQUE"],
  exportFormats: ["json", "svg", "png", "mermaid", "pbSchema", "pbMigration", "pbTypes"],
  frameworkCodegen: false,
  ddlImport: false,
  documentImport: true,
  documentImportSources: ["pbSchema"],
  nestedFields: false,
  fieldReferences: true,
  defaultPrimaryKey: { name: "id", type: "text" },
  defaultFieldType: "text",
  systemFields: true,
};

const DIALECTS: Record<DatabaseType, DialectCapabilities> = {
  mysql: SQL_DIALECT,
  postgres: SQL_DIALECT,
  sqlite: SQL_DIALECT,
  mssql: SQL_DIALECT,
  mongodb: {
    entityNoun: "collection",
    fieldNoun: "field",
    // References are set on a field and drawn from it, never dragged (docs/mongodb-support-plan.md).
    manualRelationships: false,
    sqlColumnOptions: false,
    indexTypes: ["INDEX", "UNIQUE"],
    exportFormats: ["json", "svg", "png", "mermaid", "mongosh", "jsonschema", "mongoose"],
    frameworkCodegen: true,
    ddlImport: false,
    documentImport: true,
    documentImportSources: ["documents", "jsonschema"],
    nestedFields: true,
    fieldReferences: true,
    defaultPrimaryKey: { name: "_id", type: "ObjectId" },
    defaultFieldType: "String",
    document: MONGODB_DOCUMENT_MODEL,
  },
  firestore: {
    entityNoun: "collection",
    fieldNoun: "field",
    manualRelationships: false,
    sqlColumnOptions: false,
    // Firestore has no unique constraints: every index is a composite query index.
    indexTypes: ["INDEX"],
    exportFormats: ["json", "svg", "png", "mermaid", "firestoreIndexes", "firestoreRules"],
    frameworkCodegen: true,
    ddlImport: false,
    documentImport: true,
    documentImportSources: ["documents", "firestoreIndexes"],
    nestedFields: true,
    fieldReferences: true,
    defaultPrimaryKey: { name: "id", type: "DocumentId" },
    defaultFieldType: "String",
    document: FIRESTORE_DOCUMENT_MODEL,
  },
  pocketbase: POCKETBASE_DIALECT,
};

export function getDialect(dbType: DatabaseType | undefined): DialectCapabilities {
  return DIALECTS[dbType ?? "mysql"] ?? SQL_DIALECT;
}

/** "Table" / "Collection", for headings and buttons. */
export function entityLabel(dbType: DatabaseType | undefined, plural = false): string {
  const noun = getDialect(dbType).entityNoun;
  const word = plural ? `${noun}s` : noun;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** "Column" / "Field", for headings and buttons. */
export function fieldLabel(dbType: DatabaseType | undefined, plural = false): string {
  const noun = getDialect(dbType).fieldNoun;
  const word = plural ? `${noun}s` : noun;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** Prefix of a new entity's default name: "new_table" / "new_collection". */
export function newEntityNamePrefix(dbType: DatabaseType | undefined): string {
  return `new_${getDialect(dbType).entityNoun}`;
}

/**
 * Firestore's document ID row: shown so references can point at it, but it
 * isn't a stored field, so its name, type and existence are fixed.
 */
export function isFixedKeyColumn(dbType: DatabaseType | undefined, column: Pick<Column, "pk" | "parentId" | "type"> & { pocketbase?: Column["pocketbase"] }): boolean {
  if (getDialect(dbType).systemFields) return !!column.pocketbase?.options?.system || (!!column.pk && !column.parentId);
  const key = getDialect(dbType).document?.key;
  return !!key && !key.stored && !!column.pk && !column.parentId && column.type === key.type;
}

/** The key column a new table or collection starts with. */
export function initialPrimaryKeyColumn(dbType: DatabaseType | undefined): Column {
  const pk = getDialect(dbType).defaultPrimaryKey;
  const column: Column = { id: `col_${Date.now()}`, name: pk?.name ?? "id", type: pk?.type ?? "INT", pk: true, nullable: false };
  if (dbType === "pocketbase") column.pocketbase = { options: { ...POCKETBASE_ID_OPTIONS } };
  return column;
}

/** Options of PocketBase's `id` field: 15 random lowercase letters and digits. */
export const POCKETBASE_ID_OPTIONS: Readonly<Record<string, unknown>> = {
  autogeneratePattern: "[a-z0-9]{15}",
  hidden: false,
  max: 15,
  min: 15,
  pattern: "^[a-z0-9]+$",
  presentable: false,
  primaryKey: true,
  system: true,
};

/**
 * The fields a new table or collection starts with: the key, plus PocketBase's
 * `created` and `updated` timestamps, which its Admin UI adds to every new collection.
 */
export function initialColumns(dbType: DatabaseType | undefined): Column[] {
  const key = initialPrimaryKeyColumn(dbType);
  if (dbType !== "pocketbase") return [key];
  const stamp = (name: string, onUpdate: boolean, suffix: string): Column => ({
    id: `${key.id}_${suffix}`,
    name,
    type: "autodate",
    nullable: true,
    pocketbase: { options: { hidden: false, onCreate: true, onUpdate, presentable: false, system: false } },
  });
  return [key, stamp("created", false, "c"), stamp("updated", true, "u")];
}
