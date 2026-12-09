import { type DatabaseType, type Diagram } from "./types";

export const postgresDataTypes = [
  // Numeric Types
  "BIGINT", "BIGSERIAL", "DECIMAL", "DOUBLE PRECISION", "INTEGER", "MONEY", "REAL", "SMALLINT", "SERIAL", "SMALLSERIAL",
  // Character Types
  "CHAR", "VARCHAR", "TEXT",
  // Binary Types
  "BYTEA",
  // Date/Time Types
  "DATE", "INTERVAL", "TIME", "TIMETZ", "TIMESTAMP", "TIMESTAMPTZ",
  // Boolean Type
  "BOOLEAN",
  // Enum Type
  "ENUM",
  // Geometric Types
  "BOX", "CIRCLE", "LINE", "LSEG", "PATH", "POINT", "POLYGON",
  // Network Address Types
  "CIDR", "INET", "MACADDR", "MACADDR8",
  // Bit String Types
  "BIT", "BIT VARYING",
  // Text Search Types
  "TSQUERY", "TSVECTOR",
  // UUID Type
  "UUID",
  // XML Type
  "XML",
  // JSON Types
  "JSON", "JSONB",
  // Range Types
  "DATERANGE", "INT4RANGE", "INT8RANGE", "NUMRANGE", "TSRANGE", "TSTZRANGE",
];

export const mysqlDataTypes = [
  // Numeric Types
  "TINYINT", "SMALLINT", "MEDIUMINT", "INT", "BIGINT", "DECIMAL", "FLOAT", "DOUBLE", "BIT",
  // String Types
  "CHAR", "VARCHAR", "BINARY", "VARBINARY", "TINYBLOB", "BLOB", "MEDIUMBLOB", "LONGBLOB", "TINYTEXT", "TEXT", "MEDIUMTEXT", "LONGTEXT", "ENUM", "SET",
  // Date and Time Types
  "DATE", "TIME", "DATETIME", "TIMESTAMP", "YEAR",
  // JSON Type
  "JSON",
  // Spatial Types
  "GEOMETRY", "POINT", "LINESTRING", "POLYGON", "MULTIPOINT", "MULTILINESTRING", "MULTIPOLYGON", "GEOMETRYCOLLECTION",
];

export const sqliteDataTypes = [
  // SQLite accepts arbitrary declared type names, but these are the common
  // names users encounter in SQLite schemas and the editor can suggest.
  "INTEGER", "INT", "BIGINT", "SMALLINT", "TINYINT",
  "REAL", "DOUBLE", "DOUBLE PRECISION", "FLOAT",
  "NUMERIC", "DECIMAL", "BOOLEAN",
  "TEXT", "CHAR", "VARCHAR", "CLOB", "BLOB",
  "DATE", "DATETIME", "JSON",
];

export const mssqlDataTypes = [
  // Exact Numerics
  "BIT", "TINYINT", "SMALLINT", "INT", "BIGINT", "DECIMAL", "NUMERIC", "MONEY", "SMALLMONEY",
  // Approximate Numerics
  "FLOAT", "REAL",
  // Character Strings
  "CHAR", "VARCHAR", "VARCHAR(MAX)", "TEXT",
  // Unicode Character Strings
  "NCHAR", "NVARCHAR", "NVARCHAR(MAX)", "NTEXT",
  // Binary Strings
  "BINARY", "VARBINARY", "VARBINARY(MAX)", "IMAGE",
  // Date and Time Types
  "DATE", "TIME", "DATETIME", "DATETIME2", "SMALLDATETIME", "DATETIMEOFFSET",
  // Other Types
  "UNIQUEIDENTIFIER", "XML", "ROWVERSION", "SQL_VARIANT", "HIERARCHYID",
  // Spatial Types
  "GEOGRAPHY", "GEOMETRY",
];

export const mongodbDataTypes = [
  // Identifiers
  "ObjectId", "UUID",
  // Strings and numbers
  "String", "Int32", "Int64", "Double", "Decimal128",
  // Other scalars
  "Boolean", "Date", "Timestamp", "Binary",
  // Documents and arrays
  "Object", "Array",
  // Geospatial (GeoJSON)
  "Point",
  // Any BSON value
  "Mixed",
];

export const firestoreDataTypes = [
  "String", "Integer", "Double", "Boolean", "Timestamp", "GeoPoint",
  "Reference", "Bytes", "Map", "Array", "Null", "Vector",
];

/** PocketBase field types (v0.23 and later). */
export const pocketbaseDataTypes = [
  "text", "editor", "number", "bool", "email", "url", "date", "autodate",
  "select", "file", "relation", "json", "geoPoint", "password",
];

export const dataTypes: Record<DatabaseType, string[]> = {
  postgres: postgresDataTypes,
  mysql: mysqlDataTypes,
  sqlite: sqliteDataTypes,
  mssql: mssqlDataTypes,
  mongodb: mongodbDataTypes,
  firestore: firestoreDataTypes,
  pocketbase: pocketbaseDataTypes,
};

// Display names for supported database types
export const dbTypeDisplay: Record<DatabaseType, string> = {
  postgres: "PostgreSQL",
  mysql: "MySQL",
  sqlite: "SQLite",
  mssql: "SQL Server",
  mongodb: "MongoDB",
  firestore: "Cloud Firestore",
  pocketbase: "PocketBase",
};
/** One line per database on the selection cards. */
export const DB_DESCRIPTIONS: Record<DatabaseType, string> = {
  mysql: "Relational: tables and foreign keys",
  postgres: "Relational, with schemas",
  sqlite: "Relational, in a single file",
  mssql: "Relational: T-SQL",
  mongodb: "Documents with embeds and references",
  firestore: "Documents with subcollections",
  pocketbase: "Collections with relation fields",
};

/** "PostgreSQL", or "Supabase (PostgreSQL)" for a diagram with the Supabase profile. */
export function diagramTypeLabel(diagram: Pick<Diagram, "dbType" | "data">): string {
  return diagram.data.platform === "supabase" ? "Supabase (PostgreSQL)" : dbTypeDisplay[diagram.dbType];
}
