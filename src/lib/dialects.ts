import { type Column, type DatabaseType } from "./types";

/** Export formats offered in the Export dialog. */
export type ExportFormatId = "json" | "svg" | "png" | "sql" | "dbml" | "mermaid" | "mongosh" | "jsonschema" | "mongoose";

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
  /** Primary key field every new entity starts with, if the dialect has a fixed one. */
  defaultPrimaryKey?: { name: string; type: string } | undefined;
  /** Object and Array-of-Object fields can hold sub-fields. */
  nestedFields: boolean;
  /** Fields own references (`column.ref`); relationship edges are derived from them. */
  fieldReferences: boolean;
  /** Type given to a newly added field; the first type in the list when unset. */
  defaultFieldType?: string | undefined;
}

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
    frameworkCodegen: false,
    ddlImport: false,
    documentImport: true,
    nestedFields: true,
    fieldReferences: true,
    defaultPrimaryKey: { name: "_id", type: "ObjectId" },
    defaultFieldType: "String",
  },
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

/** The key column a new table or collection starts with. */
export function initialPrimaryKeyColumn(dbType: DatabaseType | undefined): Column {
  const pk = getDialect(dbType).defaultPrimaryKey;
  return { id: `col_${Date.now()}`, name: pk?.name ?? "id", type: pk?.type ?? "INT", pk: true, nullable: false };
}
