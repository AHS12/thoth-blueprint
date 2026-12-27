import { type Column } from "@/lib/types";
import { type SqlDialect, type TypeNote } from "./types";

/**
 * Column types without their dialect: what a type stores, not what it is called. Every dialect's
 * types are read into this form and written out of it, so adding one means one reader and one
 * writer instead of a table for each pair.
 */
export type NeutralType =
  | { kind: "boolean" }
  | { kind: "integer"; bits: 8 | 16 | 24 | 32 | 64; unsigned: boolean }
  | { kind: "decimal"; precision: number | undefined; scale: number }
  | { kind: "money"; small: boolean }
  | { kind: "float"; double: boolean }
  | { kind: "char" | "varchar"; length: number; unicode: boolean }
  | { kind: "text"; size: "tiny" | "normal" | "medium" | "long" }
  | { kind: "binary" | "varbinary"; length: number }
  | { kind: "blob"; size: "tiny" | "normal" | "medium" | "long" }
  | { kind: "bits"; length: number; varying: boolean }
  | { kind: "date" | "year" | "uuid" | "json" | "xml" | "enum" | "set" | "rowversion" | "computed" }
  | { kind: "time" | "datetime"; zoned: boolean }
  | { kind: "spatial"; shape: string }
  | { kind: "array" }
  /** A type with no counterpart elsewhere that reads well as text of up to `length` characters. */
  | { kind: "textual"; length: number | undefined }
  | { kind: "unknown" };

/** The column's type as the target writes it. */
export interface TargetType {
  type: string;
  length?: number;
  precision?: number;
  scale?: number;
  note?: TypeNote;
}

/** Longest text MySQL can index: 3072 bytes at four bytes a character. */
export const MYSQL_MAX_KEY_CHARS = 768;
const KEY_TEXT_LENGTH: Record<SqlDialect, number> = { mysql: 255, mssql: 450, postgres: 0, sqlite: 0 };
/** Above this a VARCHAR no longer fits in a MySQL row at four bytes a character. */
const MYSQL_MAX_VARCHAR = 16383;

const positive = (n: number | undefined): number | undefined => (n && n > 0 ? n : undefined);

/** Splits "DECIMAL(10, 2) UNSIGNED" into its name and numbers; most columns keep these in their own fields. */
function splitType(raw: string): { name: string; params: number[]; max: boolean } {
  const upper = raw.toUpperCase().trim();
  const inside = /\(([^)]*)\)/.exec(upper)?.[1] ?? "";
  return {
    name: upper.replace(/\([^)]*\)/g, " ").replace(/\b(UNSIGNED|ZEROFILL|SIGNED)\b/g, " ").replace(/\s+/g, " ").replace(/ \[/g, "[").trim(),
    params: inside.split(",").map((p) => parseInt(p, 10)).filter((n) => !Number.isNaN(n)),
    max: inside.trim() === "MAX",
  };
}

const integer = (bits: 8 | 16 | 24 | 32 | 64, unsigned = false): NeutralType => ({ kind: "integer", bits, unsigned });

export function readType(column: Column, source: SqlDialect): NeutralType {
  const { name, params, max } = splitType(column.type);
  const unsigned = !!column.isUnsigned || /\bUNSIGNED\b/i.test(column.type);
  // Importers keep a single parameter in `length`, the editor and SQL Server's importer in `precision`.
  const length = positive(column.length) ?? positive(params[0]);
  if (name.endsWith("[]")) return { kind: "array" };

  switch (name) {
    case "BOOLEAN":
    case "BOOL":
      return { kind: "boolean" };
    case "BIT":
      if (source === "mssql" || (source === "mysql" && (length ?? 1) === 1)) return { kind: "boolean" };
      return { kind: "bits", length: length ?? 1, varying: false };
    case "BIT VARYING":
    case "VARBIT":
      return { kind: "bits", length: length ?? 0, varying: true };
    case "TINYINT":
    case "INT1":
      if (source === "mysql" && length === 1) return { kind: "boolean" };
      // SQL Server's TINYINT is 0 to 255
      return integer(8, unsigned || source === "mssql");
    case "SMALLINT":
    case "INT2":
    case "SMALLSERIAL":
      return integer(16, unsigned);
    case "MEDIUMINT":
      return integer(24, unsigned);
    case "INT":
    case "INTEGER":
      // SQLite stores up to 64 bits whatever the declared name
      return integer(source === "sqlite" ? 64 : 32, unsigned);
    case "INT4":
    case "SERIAL":
      return integer(32, unsigned);
    case "BIGINT":
    case "INT8":
    case "BIGSERIAL":
      return integer(64, unsigned);
    case "DECIMAL":
    case "NUMERIC":
    case "DEC": {
      const precision = positive(column.precision) ?? length;
      if (precision) return { kind: "decimal", precision, scale: column.scale ?? params[1] ?? 0 };
      if (source === "postgres" || source === "sqlite") return { kind: "decimal", precision: undefined, scale: 0 };
      // An imported column without parameters has zeroes, and means the dialect's own default.
      if (column.precision === 0) return { kind: "decimal", precision: source === "mssql" ? 18 : 10, scale: 0 };
      return { kind: "decimal", precision: 10, scale: 2 };
    }
    case "MONEY":
      return { kind: "money", small: false };
    case "SMALLMONEY":
      return { kind: "money", small: true };
    case "FLOAT": {
      const precision = positive(column.precision) ?? length;
      if (source === "mysql") return { kind: "float", double: (precision ?? 0) > 24 };
      return { kind: "float", double: (precision ?? 53) > 24 };
    }
    case "REAL":
      return { kind: "float", double: source === "mysql" || source === "sqlite" };
    case "FLOAT4":
      return { kind: "float", double: false };
    case "DOUBLE":
    case "DOUBLE PRECISION":
    case "FLOAT8":
      return { kind: "float", double: true };
    case "CHAR":
    case "CHARACTER":
    case "BPCHAR":
    case "NCHAR":
      return { kind: "char", length: length ?? 1, unicode: name === "NCHAR" || source !== "mssql" };
    case "VARCHAR":
    case "CHARACTER VARYING":
    case "NVARCHAR":
      if (max) return { kind: "text", size: "long" };
      if (!length && (source === "postgres" || source === "sqlite")) return { kind: "text", size: "long" };
      return { kind: "varchar", length: length ?? 255, unicode: name === "NVARCHAR" || source !== "mssql" };
    case "TINYTEXT":
      return { kind: "text", size: "tiny" };
    case "MEDIUMTEXT":
      return { kind: "text", size: "medium" };
    case "TEXT":
      return { kind: "text", size: source === "mysql" ? "normal" : "long" };
    case "LONGTEXT":
    case "NTEXT":
    case "CLOB":
    case "CITEXT":
      return { kind: "text", size: "long" };
    case "BINARY":
      return { kind: "binary", length: length ?? 1 };
    case "VARBINARY":
      return max ? { kind: "blob", size: "long" } : { kind: "varbinary", length: length ?? 255 };
    case "TINYBLOB":
      return { kind: "blob", size: "tiny" };
    case "MEDIUMBLOB":
      return { kind: "blob", size: "medium" };
    case "BLOB":
      return { kind: "blob", size: source === "mysql" ? "normal" : "long" };
    case "LONGBLOB":
    case "BYTEA":
    case "IMAGE":
      return { kind: "blob", size: "long" };
    case "DATE":
      return { kind: "date" };
    case "TIME":
    case "TIME WITHOUT TIME ZONE":
      return { kind: "time", zoned: false };
    case "TIMETZ":
    case "TIME WITH TIME ZONE":
      return { kind: "time", zoned: true };
    case "TIMESTAMP":
      // MySQL's TIMESTAMP is a moment in time (stored as UTC); PostgreSQL's has no zone.
      return { kind: "datetime", zoned: source === "mysql" };
    case "DATETIME":
    case "DATETIME2":
    case "SMALLDATETIME":
    case "TIMESTAMP WITHOUT TIME ZONE":
      return { kind: "datetime", zoned: false };
    case "TIMESTAMPTZ":
    case "TIMESTAMP WITH TIME ZONE":
    case "DATETIMEOFFSET":
      return { kind: "datetime", zoned: true };
    case "YEAR":
      return { kind: "year" };
    case "UUID":
    case "UNIQUEIDENTIFIER":
      return { kind: "uuid" };
    case "JSON":
    case "JSONB":
      return { kind: "json" };
    case "XML":
      return { kind: "xml" };
    case "ENUM":
      return { kind: column.enumValues ? "enum" : "unknown" };
    case "SET":
      return { kind: "set" };
    case "ROWVERSION":
      return { kind: "rowversion" };
    case "COMPUTED":
      return { kind: "computed" };
    case "POINT":
    case "POLYGON":
    case "LINESTRING":
    case "MULTIPOINT":
    case "MULTILINESTRING":
    case "MULTIPOLYGON":
    case "GEOMETRYCOLLECTION":
    case "GEOMETRY":
    case "GEOGRAPHY":
      return { kind: "spatial", shape: name };
    case "INET":
    case "CIDR":
      return { kind: "textual", length: 43 };
    case "MACADDR":
    case "MACADDR8":
      return { kind: "textual", length: 23 };
    case "INTERVAL":
    case "DATERANGE":
    case "INT4RANGE":
    case "INT8RANGE":
    case "NUMRANGE":
    case "TSRANGE":
    case "TSTZRANGE":
    case "BOX":
    case "CIRCLE":
    case "LINE":
    case "LSEG":
      return { kind: "textual", length: 255 };
    case "PATH":
    case "TSVECTOR":
    case "TSQUERY":
    case "HIERARCHYID":
    case "SQL_VARIANT":
      return { kind: "textual", length: undefined };
    default:
      return { kind: "unknown" };
  }
}

/** `isKey`: the column is part of a key, a unique constraint or a relationship, so it must be indexable. */
export function writeType(type: NeutralType, target: SqlDialect, isKey: boolean): TargetType {
  // An unsigned BIGINT only fits a decimal elsewhere. Keys stay BIGINT: they are counted up from 1, and
  // auto-increment and relationships need an integer.
  if (type.kind === "integer" && type.bits === 64 && type.unsigned && !isKey && (target === "postgres" || target === "mssql")) {
    return { type: target === "postgres" ? "NUMERIC" : "DECIMAL", precision: 20, scale: 0 };
  }
  switch (target) {
    case "mysql":
      return writeMysql(type, isKey);
    case "postgres":
      return writePostgres(type);
    case "sqlite":
      return writeSqlite(type);
    case "mssql":
      return writeMssql(type, isKey);
  }
}

function decimal(name: string, type: { precision: number | undefined; scale: number }, maxPrecision: number, maxScale: number): TargetType {
  // PostgreSQL's NUMERIC without parameters holds any number; the others need a size.
  if (type.precision === undefined) return { type: name, precision: 38, scale: 10, note: "precision" };
  const precision = Math.min(type.precision, maxPrecision);
  const scale = Math.max(0, Math.min(type.scale, maxScale, precision));
  const clipped = precision !== type.precision || scale !== type.scale;
  return { type: name, precision, scale, ...(clipped ? { note: "precision" as const } : {}) };
}

function writeMysql(type: NeutralType, isKey: boolean): TargetType {
  const keyText: TargetType = { type: "VARCHAR", length: KEY_TEXT_LENGTH.mysql, note: "keyLength" };
  switch (type.kind) {
    case "boolean":
      return { type: "TINYINT", length: 1 };
    case "integer":
      // SQL Server's TINYINT (0 to 255) fits a SMALLINT without needing UNSIGNED
      if (type.bits === 8) return { type: type.unsigned ? "SMALLINT" : "TINYINT" };
      return { type: type.bits === 16 ? "SMALLINT" : type.bits === 24 ? "MEDIUMINT" : type.bits === 32 ? "INT" : "BIGINT" };
    case "decimal":
      return decimal("DECIMAL", type, 65, 30);
    case "money":
      return { type: "DECIMAL", precision: type.small ? 10 : 19, scale: 4 };
    case "float":
      return { type: type.double ? "DOUBLE" : "FLOAT" };
    case "char":
      return type.length > 255 ? { type: "VARCHAR", length: type.length } : { type: "CHAR", length: type.length };
    case "varchar":
      if (isKey && type.length > MYSQL_MAX_KEY_CHARS) return { type: "VARCHAR", length: MYSQL_MAX_KEY_CHARS, note: "keyLength" };
      return type.length > MYSQL_MAX_VARCHAR ? { type: "LONGTEXT" } : { type: "VARCHAR", length: type.length };
    case "text":
      if (isKey) return keyText;
      return { type: { tiny: "TINYTEXT", normal: "TEXT", medium: "MEDIUMTEXT", long: "LONGTEXT" }[type.size] };
    case "binary":
      return type.length > 255 ? { type: "VARBINARY", length: type.length } : { type: "BINARY", length: type.length };
    case "varbinary":
      return { type: "VARBINARY", length: type.length };
    case "blob":
      if (isKey) return { type: "VARBINARY", length: 255, note: "keyLength" };
      return { type: { tiny: "TINYBLOB", normal: "BLOB", medium: "MEDIUMBLOB", long: "LONGBLOB" }[type.size] };
    case "bits":
      return !type.varying && type.length <= 64
        ? { type: "BIT", length: type.length }
        : { type: "VARBINARY", length: Math.ceil((type.length || 2040) / 8), note: "closest" };
    case "date":
      return { type: "DATE" };
    case "time":
      return { type: "TIME", ...(type.zoned ? { note: "timeZone" as const } : {}) };
    case "datetime":
      return { type: "DATETIME", ...(type.zoned ? { note: "timeZone" as const } : {}) };
    case "year":
      return { type: "YEAR" };
    case "uuid":
      return { type: "CHAR", length: 36 };
    case "json":
      return { type: "JSON" };
    case "array":
      return { type: "JSON", note: "closest" };
    case "xml":
      return { type: "LONGTEXT", note: "closest" };
    case "enum":
      return { type: "ENUM" };
    case "set":
      return { type: "SET" };
    case "rowversion":
      return { type: "BINARY", length: 8, note: "rowversion" };
    case "spatial":
      return type.shape === "GEOGRAPHY" ? { type: "GEOMETRY", note: "closest" } : { type: type.shape };
    case "textual":
      if (type.length) return { type: "VARCHAR", length: type.length, note: "closest" };
      return isKey ? keyText : { type: "LONGTEXT", note: "closest" };
    case "computed":
      return { type: "VARCHAR", length: 255, note: "computed" };
    case "unknown":
      return isKey ? { ...keyText, note: "unknown" } : { type: "LONGTEXT", note: "unknown" };
  }
}

function writePostgres(type: NeutralType): TargetType {
  switch (type.kind) {
    case "boolean":
      return { type: "BOOLEAN" };
    case "integer":
      return { type: { 8: "SMALLINT", 16: type.unsigned ? "INTEGER" : "SMALLINT", 24: "INTEGER", 32: type.unsigned ? "BIGINT" : "INTEGER", 64: "BIGINT" }[type.bits] };
    case "decimal":
      return type.precision === undefined ? { type: "NUMERIC" } : decimal("NUMERIC", type, 1000, 1000);
    case "money":
      return { type: "NUMERIC", precision: type.small ? 10 : 19, scale: 4 };
    case "float":
      return { type: type.double ? "DOUBLE PRECISION" : "REAL" };
    case "char":
      return { type: "CHAR", length: type.length };
    case "varchar":
      return { type: "VARCHAR", length: type.length };
    case "text":
      return { type: "TEXT" };
    case "binary":
    case "varbinary":
    case "blob":
      return { type: "BYTEA" };
    case "bits":
      return { type: type.varying ? "BIT VARYING" : "BIT", length: type.length };
    case "date":
      return { type: "DATE" };
    case "time":
      return { type: type.zoned ? "TIMETZ" : "TIME" };
    case "datetime":
      return { type: type.zoned ? "TIMESTAMPTZ" : "TIMESTAMP" };
    case "year":
      return { type: "SMALLINT" };
    case "uuid":
      return { type: "UUID" };
    case "json":
      return { type: "JSONB" };
    case "xml":
      return { type: "XML" };
    case "enum":
      return { type: "ENUM" };
    case "set":
      return { type: "TEXT", note: "closest" };
    case "rowversion":
      return { type: "BYTEA", note: "rowversion" };
    case "spatial":
      if (type.shape === "POINT" || type.shape === "POLYGON") return { type: type.shape };
      if (type.shape === "LINESTRING") return { type: "PATH" };
      return { type: type.shape === "GEOGRAPHY" ? "GEOGRAPHY" : "GEOMETRY", note: "postgis" };
    case "array":
      return { type: "JSONB", note: "closest" };
    case "textual":
      return { type: "TEXT", note: "closest" };
    case "computed":
      return { type: "TEXT", note: "computed" };
    case "unknown":
      return { type: "TEXT", note: "unknown" };
  }
}

function writeSqlite(type: NeutralType): TargetType {
  switch (type.kind) {
    case "boolean":
      return { type: "BOOLEAN" };
    case "integer":
    case "year":
      return { type: "INTEGER" };
    case "decimal":
      return type.precision === undefined ? { type: "NUMERIC" } : { type: "DECIMAL", precision: type.precision, scale: type.scale };
    case "money":
      return { type: "DECIMAL", precision: type.small ? 10 : 19, scale: 4 };
    case "float":
      return { type: "REAL" };
    case "char":
      return { type: "CHAR", length: type.length };
    case "varchar":
      return { type: "VARCHAR", length: type.length };
    case "text":
    case "uuid":
      return { type: "TEXT" };
    case "binary":
    case "varbinary":
    case "blob":
      return { type: "BLOB" };
    case "bits":
      return { type: "TEXT", note: "closest" };
    case "date":
      return { type: "DATE" };
    case "time":
      return { type: "TEXT", ...(type.zoned ? { note: "timeZone" as const } : {}) };
    case "datetime":
      return { type: "DATETIME", ...(type.zoned ? { note: "timeZone" as const } : {}) };
    case "json":
      return { type: "JSON" };
    case "array":
      return { type: "JSON", note: "closest" };
    case "enum":
      return { type: "TEXT", note: "check" };
    case "rowversion":
      return { type: "BLOB", note: "rowversion" };
    case "xml":
    case "set":
    case "spatial":
    case "textual":
      return { type: "TEXT", note: "closest" };
    case "computed":
      return { type: "TEXT", note: "computed" };
    case "unknown":
      return { type: "TEXT", note: "unknown" };
  }
}

function writeMssql(type: NeutralType, isKey: boolean): TargetType {
  const keyText: TargetType = { type: "NVARCHAR", length: KEY_TEXT_LENGTH.mssql, note: "keyLength" };
  switch (type.kind) {
    case "boolean":
      return { type: "BIT" };
    case "integer":
      if (type.bits === 8) return { type: type.unsigned ? "TINYINT" : "SMALLINT" };
      if (type.bits === 16) return { type: type.unsigned ? "INT" : "SMALLINT" };
      return { type: type.bits === 64 || (type.bits === 32 && type.unsigned) ? "BIGINT" : "INT" };
    case "decimal":
      return decimal("DECIMAL", type, 38, 38);
    case "money":
      return { type: type.small ? "SMALLMONEY" : "MONEY" };
    case "float":
      return { type: type.double ? "FLOAT" : "REAL" };
    case "char":
      return type.length > 4000 ? { type: "NVARCHAR(MAX)" } : { type: "NCHAR", length: type.length };
    case "varchar":
      if (type.length > 4000) return isKey ? keyText : { type: "NVARCHAR(MAX)" };
      return { type: "NVARCHAR", length: type.length };
    case "text":
      if (isKey) return keyText;
      return type.size === "tiny" ? { type: "NVARCHAR", length: 255 } : { type: "NVARCHAR(MAX)" };
    case "binary":
    case "varbinary":
      if (type.length > 8000) return { type: "VARBINARY(MAX)" };
      return { type: type.kind === "binary" ? "BINARY" : "VARBINARY", length: type.length };
    case "blob":
      if (isKey) return { type: "VARBINARY", length: 900, note: "keyLength" };
      return type.size === "tiny" ? { type: "VARBINARY", length: 255 } : { type: "VARBINARY(MAX)" };
    case "bits":
      if (type.length === 1 && !type.varying) return { type: "BIT" };
      return { type: "VARBINARY", length: Math.min(8000, Math.ceil((type.length || 2040) / 8)), note: "closest" };
    case "date":
      return { type: "DATE" };
    case "time":
      return { type: "TIME", ...(type.zoned ? { note: "timeZone" as const } : {}) };
    case "datetime":
      return { type: type.zoned ? "DATETIMEOFFSET" : "DATETIME2" };
    case "year":
      return { type: "SMALLINT" };
    case "uuid":
      return { type: "UNIQUEIDENTIFIER" };
    case "json":
    case "array":
      return { type: "NVARCHAR(MAX)", note: "closest" };
    case "xml":
      return { type: "XML" };
    case "enum":
      return { type: "NVARCHAR", length: 255, note: "check" };
    case "set":
      return { type: "NVARCHAR", length: 255, note: "closest" };
    case "rowversion":
      return { type: "ROWVERSION" };
    case "spatial":
      return type.shape === "GEOGRAPHY" || type.shape === "GEOMETRY" ? { type: type.shape } : { type: "GEOMETRY", note: "closest" };
    case "textual":
      if (type.length) return { type: "NVARCHAR", length: type.length, note: "closest" };
      return isKey ? keyText : { type: "NVARCHAR(MAX)", note: "closest" };
    case "computed":
      return { type: "NVARCHAR", length: 255, note: "computed" };
    case "unknown":
      return isKey ? { ...keyText, note: "unknown" } : { type: "NVARCHAR(MAX)", note: "unknown" };
  }
}

/** The type as people write it, for the list of changes: "VARCHAR(255)", "INT UNSIGNED". */
export function displayType(column: Column): string {
  const base = column.type.trim();
  const unsigned = column.isUnsigned && !/UNSIGNED/i.test(base) ? " UNSIGNED" : "";
  if (base.includes("(")) return `${base}${unsigned}`;
  const precision = positive(column.precision);
  const length = positive(column.length);
  const size = precision ? (column.scale ? `(${precision},${column.scale})` : `(${precision})`) : length ? `(${length})` : "";
  return `${base}${size}${unsigned}`;
}

/** Whether the target can put an ordinary or unique index on a column of this type. */
export function canIndex(column: Column, target: SqlDialect): boolean {
  const type = column.type.toUpperCase();
  switch (target) {
    case "mysql":
      return !/TEXT|BLOB|^JSON$/.test(type) && !(type === "VARCHAR" && (column.length ?? 0) > MYSQL_MAX_KEY_CHARS);
    case "postgres":
      return !/^(JSON|XML|POINT|POLYGON|PATH|GEOMETRY|GEOGRAPHY)$/.test(type);
    case "mssql":
      return !/\(MAX\)|^(TEXT|NTEXT|IMAGE|XML|GEOMETRY|GEOGRAPHY)$/.test(type);
    case "sqlite":
      return true;
  }
}
