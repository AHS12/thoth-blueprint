import { type DatabaseType, type Diagram } from "@/lib/types";

/** The relational dialects a schema can be converted between. */
export type SqlDialect = Extract<DatabaseType, "mysql" | "postgres" | "sqlite" | "mssql">;

/** Why a type mapping deserves a look. The dialog explains each one (`convert.typeNotes`). */
export type TypeNote =
  | "closest"
  | "check"
  | "computed"
  | "keyLength"
  | "postgis"
  | "precision"
  | "rowversion"
  | "timeZone"
  | "unknown";

/** Columns that went from one type to another, grouped so a large schema stays readable. */
export interface TypeChange {
  from: string;
  to: string;
  note?: TypeNote;
  /** "table.column" */
  columns: string[];
}

/** Something that could not be carried over as it was. The dialog explains each one (`convert.warnings`). */
export type ConversionWarningCode =
  | "autoIncrementRemoved"
  | "cascadeRemoved"
  | "checksRemoved"
  | "defaultsRemoved"
  | "externalTables"
  | "fractionalSeconds"
  | "generatedRemoved"
  | "indexesRemoved"
  | "indexesRenamed"
  | "longNames"
  | "nullableUnique"
  | "partitionsRemoved"
  | "policiesRemoved"
  | "setDefaultRemoved"
  | "sqlExtrasRemoved"
  | "tablesRenamed";

export interface ConversionWarning {
  code: ConversionWarningCode;
  /** What it applies to: table, column, index or constraint names, with the old expression where that helps. */
  items: string[];
}

export interface ConversionResult {
  data: Diagram["data"];
  tables: number;
  relationships: number;
  typeChanges: TypeChange[];
  warnings: ConversionWarning[];
  /** Sentences that are already translated (the document converters report these). */
  notes: string[];
}
