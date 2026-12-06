import { type DatabaseType } from "@/lib/types";

/** Database-neutral column type, mapped from the dialect-specific type in the diagram. */
export type LogicalType =
  | "string"
  | "char"
  | "text"
  | "mediumText"
  | "longText"
  | "tinyInt"
  | "smallInt"
  | "int"
  | "bigInt"
  | "decimal"
  | "float"
  | "double"
  | "boolean"
  | "date"
  | "time"
  | "dateTime"
  | "dateTimeTz"
  | "timestamp"
  | "year"
  | "json"
  | "uuid"
  | "binary"
  | "enum"
  | "set";

export type CgDefault =
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  | { kind: "null" }
  /** A SQL expression such as CURRENT_TIMESTAMP or gen_random_uuid(). */
  | { kind: "expression"; value: string };

export type RefAction = "CASCADE" | "SET NULL" | "RESTRICT" | "NO ACTION" | "SET DEFAULT";

export interface CgColumn {
  id: string;
  /** Column name exactly as in the diagram (trimmed). */
  name: string;
  /** The dialect type as written in the diagram, e.g. VARCHAR or NVARCHAR. */
  rawType: string;
  type: LogicalType;
  length?: number | undefined;
  precision?: number | undefined;
  scale?: number | undefined;
  nullable: boolean;
  /** Part of the primary key (single or composite). */
  pk: boolean;
  /** Has a single-column UNIQUE constraint. */
  unique: boolean;
  autoIncrement: boolean;
  unsigned: boolean;
  default?: CgDefault | undefined;
  comment?: string | undefined;
  enumValues: string[];
  generated?: { expression: string; stored: boolean } | undefined;
}

export interface CgIndex {
  name: string;
  /** Column names, in index order. */
  columns: string[];
  unique: boolean;
}

export interface CgForeignKey {
  /** Constraint name from the diagram, when one was imported or set. */
  constraintName?: string | undefined;
  /** Table that holds the foreign-key columns. */
  table: string;
  tableId: string;
  columns: string[];
  /** Referenced table. */
  refTable: string;
  refTableId: string;
  refColumns: string[];
  onDelete?: RefAction | undefined;
  onUpdate?: RefAction | undefined;
  /** One-to-one when the edge says so or the foreign-key columns are unique. */
  oneToOne: boolean;
  /**
   * The referenced table is created after this table (a cycle between tables),
   * so the constraint has to be added in a later migration.
   */
  deferred: boolean;
}

export interface CgTable {
  id: string;
  /** Table name exactly as in the diagram (trimmed). */
  name: string;
  schema?: string | undefined;
  comment?: string | undefined;
  columns: CgColumn[];
  /** Primary-key column names, in column order. */
  primaryKey: string[];
  indexes: CgIndex[];
  /** Foreign keys declared on this table. */
  foreignKeys: CgForeignKey[];
  /** Foreign keys in other tables that reference this table. */
  referencedBy: CgForeignKey[];
}

export interface CgSchema {
  name: string;
  dbType: DatabaseType;
  /** Tables in creation order: referenced tables come before the tables that reference them. */
  tables: CgTable[];
  foreignKeys: CgForeignKey[];
  /** Notes about relationships that could not be generated (many-to-many, missing columns). */
  warnings: string[];
}

export interface GeneratedFile {
  /** Path inside the exported zip, using forward slashes. */
  path: string;
  content: string;
}
