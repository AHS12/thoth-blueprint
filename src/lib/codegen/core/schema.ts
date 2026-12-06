import { DbRelationship } from "@/lib/constants";
import { type AppEdge, type AppNode, type Column, type Diagram } from "@/lib/types";
import {
  type CgColumn,
  type CgDefault,
  type CgForeignKey,
  type CgIndex,
  type CgSchema,
  type CgTable,
  type LogicalType,
  type RefAction,
} from "./types";

/**
 * Turns a diagram into the normalized schema every code generator works from:
 * tables in creation order, resolved foreign keys (direction, composite columns,
 * referential actions) and typed defaults.
 */
export function buildSchema(diagram: Diagram): CgSchema {
  const nodes = diagram.data.nodes
    .filter((n) => !n.data.isDeleted)
    .sort((a, b) => (a.data.order ?? 0) - (b.data.order ?? 0));
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const warnings: string[] = [];

  const tables = new Map<string, CgTable>();
  for (const node of nodes) tables.set(node.id, toTable(node));

  const foreignKeys: CgForeignKey[] = [];
  const seen = new Set<string>();
  for (const edge of diagram.data.edges) {
    const fk = resolveForeignKey(edge, nodeById, tables, warnings);
    if (!fk) continue;
    const key = `${fk.tableId}|${fk.columns.join(",")}|${fk.refTableId}|${fk.refColumns.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    foreignKeys.push(fk);
  }

  const ordered = orderTables([...tables.values()], foreignKeys);
  const position = new Map(ordered.map((t, i) => [t.id, i]));
  for (const fk of foreignKeys) {
    fk.deferred = (position.get(fk.refTableId) ?? 0) > (position.get(fk.tableId) ?? 0);
    tables.get(fk.tableId)?.foreignKeys.push(fk);
    tables.get(fk.refTableId)?.referencedBy.push(fk);
  }

  return { name: diagram.name, dbType: diagram.dbType, tables: ordered, foreignKeys, warnings };
}

// --- Tables and columns -----------------------------------------------------

function toTable(node: AppNode): CgTable {
  const columns = (node.data.columns ?? []).map(toColumn);
  const indexes: CgIndex[] = [];
  for (const index of node.data.indices ?? []) {
    const names = index.columns
      .map((id) => columns.find((c) => c.id === id)?.name)
      .filter((n): n is string => !!n);
    if (names.length === 0) continue;
    indexes.push({
      name: index.name.trim() || `${node.data.label.trim()}_${names.join("_")}_index`,
      columns: names,
      unique: !!index.isUnique || index.type === "UNIQUE",
    });
  }
  const comment = node.data.comment?.trim();
  const schema = typeof node.data.schema === "string" ? node.data.schema.trim() : "";
  return {
    id: node.id,
    name: node.data.label.trim(),
    schema: schema || undefined,
    comment: comment || undefined,
    columns,
    primaryKey: columns.filter((c) => c.pk).map((c) => c.name),
    indexes,
    foreignKeys: [],
    referencedBy: [],
  };
}

function toColumn(col: Column): CgColumn {
  const type = toLogicalType(col);
  const enumValues = (col.enumValues ?? "")
    .split(",")
    .map((v) => v.trim().replace(/^'(.*)'$/, "$1"))
    .filter(Boolean);
  const comment = col.comment?.trim();
  return {
    id: col.id,
    name: col.name.trim(),
    rawType: col.type,
    type: enumValues.length === 0 && (type === "enum" || type === "set") ? "string" : type,
    length: col.length || undefined,
    precision: col.precision || undefined,
    scale: col.scale ?? undefined,
    nullable: !!col.nullable && !col.pk,
    pk: !!col.pk,
    unique: !!col.isUnique && !col.pk,
    autoIncrement: !!col.isAutoIncrement || /^(BIG|SMALL)?SERIAL$/i.test(col.type.trim()),
    unsigned: !!col.isUnsigned,
    default: toDefault(col.defaultValue, type),
    comment: comment || undefined,
    enumValues,
    generated:
      col.isGenerated && col.generatedExpression
        ? { expression: col.generatedExpression, stored: col.generatedType === "STORED" }
        : undefined,
  };
}

const TYPE_MAP: Record<string, LogicalType> = {
  VARCHAR: "string", NVARCHAR: "string", "CHARACTER VARYING": "string", VARCHAR2: "string",
  CITEXT: "string", INET: "string", CIDR: "string", MACADDR: "string",
  CHAR: "char", NCHAR: "char", CHARACTER: "char", BPCHAR: "char",
  TEXT: "text", TINYTEXT: "text", CLOB: "text", NTEXT: "text", XML: "text",
  MEDIUMTEXT: "mediumText", LONGTEXT: "longText",
  "VARCHAR(MAX)": "longText", "NVARCHAR(MAX)": "longText",
  TINYINT: "tinyInt", INT1: "tinyInt",
  SMALLINT: "smallInt", INT2: "smallInt", SMALLSERIAL: "smallInt", MEDIUMINT: "int",
  INT: "int", INTEGER: "int", INT4: "int", SERIAL: "int",
  BIGINT: "bigInt", INT8: "bigInt", BIGSERIAL: "bigInt",
  DECIMAL: "decimal", NUMERIC: "decimal", MONEY: "decimal", SMALLMONEY: "decimal",
  FLOAT: "float", REAL: "float", FLOAT4: "float",
  DOUBLE: "double", "DOUBLE PRECISION": "double", FLOAT8: "double",
  BOOLEAN: "boolean", BOOL: "boolean", BIT: "boolean",
  DATE: "date",
  TIME: "time", "TIME WITHOUT TIME ZONE": "time", TIMETZ: "time", "TIME WITH TIME ZONE": "time",
  DATETIME: "dateTime", DATETIME2: "dateTime", SMALLDATETIME: "dateTime",
  "TIMESTAMP WITHOUT TIME ZONE": "timestamp", TIMESTAMP: "timestamp",
  TIMESTAMPTZ: "dateTimeTz", "TIMESTAMP WITH TIME ZONE": "dateTimeTz", DATETIMEOFFSET: "dateTimeTz",
  YEAR: "year",
  JSON: "json", JSONB: "json",
  UUID: "uuid", UNIQUEIDENTIFIER: "uuid",
  BINARY: "binary", VARBINARY: "binary", "VARBINARY(MAX)": "binary", BLOB: "binary",
  TINYBLOB: "binary", MEDIUMBLOB: "binary", LONGBLOB: "binary", BYTEA: "binary", IMAGE: "binary",
  ROWVERSION: "binary",
  ENUM: "enum", SET: "set",
};

export function toLogicalType(col: Pick<Column, "type" | "length" | "precision">): LogicalType {
  const raw = col.type.trim().toUpperCase();
  const base = raw.replace(/\s*\(.*\)\s*/, "").replace(/\s+/g, " ").replace(/\[\]$/, "");
  const mapped = TYPE_MAP[raw] ?? TYPE_MAP[base];
  if (mapped === "tinyInt" && col.length === 1) return "boolean";
  if (mapped) return mapped;
  if (/INT/.test(base)) return "int";
  if (/CHAR|TEXT|STRING/.test(base)) return "string";
  if (/TIME/.test(base)) return "dateTime";
  return "string";
}

const NUMERIC_TYPES: ReadonlySet<LogicalType> = new Set([
  "tinyInt", "smallInt", "int", "bigInt", "decimal", "float", "double", "year",
]);

export function isNumericType(type: LogicalType): boolean {
  return NUMERIC_TYPES.has(type);
}

export function isIntegerType(type: LogicalType): boolean {
  return type === "tinyInt" || type === "smallInt" || type === "int" || type === "bigInt";
}

const EXPRESSION_DEFAULT =
  /^(CURRENT_TIMESTAMP|CURRENT_DATE|CURRENT_TIME|LOCALTIMESTAMP|LOCALTIME|CURRENT_USER|SYSDATE)(\s*\(\s*\d*\s*\))?$/i;

function toDefault(
  value: Column["defaultValue"],
  type: LogicalType
): CgDefault | undefined {
  if (value === undefined) return undefined;
  if (value === null) return { kind: "null" };
  if (typeof value === "number") return { kind: "number", value };
  if (typeof value === "boolean") return { kind: "boolean", value };
  let text = value.trim();
  if (text === "") return undefined;
  // SQL Server wraps defaults in parentheses: ((0)), ('abc'), (getdate())
  while (/^\(.*\)$/.test(text) && balanced(text.slice(1, -1))) text = text.slice(1, -1).trim();
  if (/^null$/i.test(text)) return { kind: "null" };
  const quoted = text.match(/^N?'([\s\S]*)'(::[\w\s]+)?$/);
  if (quoted) {
    const inner = (quoted[1] ?? "").replace(/''/g, "'");
    if (type === "boolean" && /^(true|false|0|1)$/i.test(inner)) {
      return { kind: "boolean", value: /^(true|1)$/i.test(inner) };
    }
    return { kind: "string", value: inner };
  }
  if (type === "boolean" && /^(true|false|b'0'|b'1'|0|1)$/i.test(text)) {
    return { kind: "boolean", value: /^(true|b'1'|1)$/i.test(text) };
  }
  if (/^-?\d+(\.\d+)?$/.test(text)) {
    return isNumericType(type) || type === "boolean"
      ? { kind: "number", value: Number(text) }
      : { kind: "string", value: text };
  }
  if (EXPRESSION_DEFAULT.test(text) || /^[\w.]+\s*\(.*\)$/.test(text) || /::/.test(text)) {
    return { kind: "expression", value: text };
  }
  return { kind: "string", value: text };
}

function balanced(text: string): boolean {
  let depth = 0;
  for (const ch of text) {
    if (ch === "(") depth++;
    else if (ch === ")" && --depth < 0) return false;
  }
  return depth === 0;
}

// --- Relationships ----------------------------------------------------------

/** Column id from a handle such as "col-1-right-source"; keeps hyphens inside the id. */
export function columnIdFromHandle(handle: string | null | undefined): string | null {
  if (!handle) return null;
  const parts = handle.split("-");
  return parts.length >= 3 ? parts.slice(0, -2).join("-") : handle;
}

function normalizeAction(value: string | undefined): RefAction | undefined {
  if (!value) return undefined;
  const upper = value.trim().toUpperCase().replace(/_/g, " ");
  switch (upper) {
    case "CASCADE":
    case "SET NULL":
    case "RESTRICT":
    case "NO ACTION":
    case "SET DEFAULT":
      return upper;
    default:
      return undefined;
  }
}

function resolveColumns(
  table: CgTable,
  names: string[] | undefined,
  fallbackId: string | null
): string[] {
  if (names && names.length > 0) {
    const resolved = names.map(
      (n) =>
        table.columns.find((c) => c.name === n.trim())?.name ??
        table.columns.find((c) => c.id === n)?.name
    );
    if (resolved.every((n): n is string => !!n)) return resolved as string[];
  }
  const byId = table.columns.find((c) => c.id === fallbackId);
  return byId ? [byId.name] : [];
}

function resolveForeignKey(
  edge: AppEdge,
  nodeById: Map<string, AppNode>,
  tables: Map<string, CgTable>,
  warnings: string[]
): CgForeignKey | null {
  const source = tables.get(edge.source);
  const target = tables.get(edge.target);
  if (!source || !target || !nodeById.has(edge.source) || !nodeById.has(edge.target)) return null;

  const relationship = edge.data?.relationship ?? DbRelationship.ONE_TO_MANY;
  if (relationship === DbRelationship.MANY_TO_MANY) {
    warnings.push(
      `Skipped the many-to-many relationship between "${source.name}" and "${target.name}": model it with a junction table.`
    );
    return null;
  }

  const sourceCols = resolveColumns(source, edge.data?.sourceColumns, columnIdFromHandle(edge.sourceHandle));
  const targetCols = resolveColumns(target, edge.data?.targetColumns, columnIdFromHandle(edge.targetHandle));
  if (sourceCols.length === 0 || targetCols.length === 0 || sourceCols.length !== targetCols.length) {
    warnings.push(
      `Skipped a relationship between "${source.name}" and "${target.name}": its columns could not be resolved.`
    );
    return null;
  }

  // Importers store the referencing table as the source (many-to-one).
  // One-to-many edges drawn by hand point from the referenced table to the referencing one.
  let childIsSource = relationship !== DbRelationship.ONE_TO_MANY;
  if (relationship === DbRelationship.ONE_TO_ONE) {
    const sourceIsKey = isKey(source, sourceCols);
    const targetIsKey = isKey(target, targetCols);
    if (sourceIsKey && !targetIsKey && primaryKeyEquals(source, sourceCols)) childIsSource = false;
  }

  const child = childIsSource ? source : target;
  const parent = childIsSource ? target : source;
  const columns = childIsSource ? sourceCols : targetCols;
  const refColumns = childIsSource ? targetCols : sourceCols;
  if (child.id === parent.id && columns.join(",") === refColumns.join(",")) return null;

  return {
    constraintName: edge.data?.constraintName?.trim() || undefined,
    table: child.name,
    tableId: child.id,
    columns,
    refTable: parent.name,
    refTableId: parent.id,
    refColumns,
    onDelete: normalizeAction(edge.data?.onDelete),
    onUpdate: normalizeAction(edge.data?.onUpdate),
    oneToOne: relationship === DbRelationship.ONE_TO_ONE || isKey(child, columns),
    deferred: false,
  };
}

function primaryKeyEquals(table: CgTable, columns: string[]): boolean {
  return (
    table.primaryKey.length === columns.length &&
    columns.every((c) => table.primaryKey.includes(c))
  );
}

/** The columns are the primary key or carry a unique constraint/index. */
function isKey(table: CgTable, columns: string[]): boolean {
  if (primaryKeyEquals(table, columns)) return true;
  if (columns.length === 1 && table.columns.find((c) => c.name === columns[0])?.unique) return true;
  return table.indexes.some(
    (i) => i.unique && i.columns.length === columns.length && columns.every((c) => i.columns.includes(c))
  );
}

/** Kahn's algorithm, stable by diagram order. Tables in a cycle keep their diagram order. */
function orderTables(tables: CgTable[], fks: CgForeignKey[]): CgTable[] {
  const deps = new Map<string, Set<string>>();
  for (const t of tables) deps.set(t.id, new Set());
  for (const fk of fks) {
    if (fk.tableId !== fk.refTableId) deps.get(fk.tableId)?.add(fk.refTableId);
  }
  const ordered: CgTable[] = [];
  const done = new Set<string>();
  let remaining = [...tables];
  while (remaining.length > 0) {
    const ready = remaining.filter((t) => [...(deps.get(t.id) ?? [])].every((d) => done.has(d)));
    // Stuck on a cycle: create the first table that is part of one; its foreign keys
    // to tables created later become deferred.
    const batch = ready.length > 0 ? ready : [firstInCycle(remaining, deps, done)];
    for (const t of batch) {
      ordered.push(t);
      done.add(t.id);
    }
    remaining = remaining.filter((t) => !done.has(t.id));
  }
  return ordered;
}

function firstInCycle(remaining: CgTable[], deps: Map<string, Set<string>>, done: Set<string>): CgTable {
  const reachesItself = (start: string): boolean => {
    const stack = [...(deps.get(start) ?? [])].filter((d) => !done.has(d));
    const seen = new Set<string>();
    while (stack.length > 0) {
      const id = stack.pop() as string;
      if (id === start) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const d of deps.get(id) ?? []) if (!done.has(d)) stack.push(d);
    }
    return false;
  };
  return remaining.find((t) => reachesItself(t.id)) ?? (remaining[0] as CgTable);
}

// --- Helpers used by several generators -------------------------------------

/** First item of a non-empty list (foreign-key or primary-key columns). */
export function first(items: readonly string[]): string {
  return items[0] ?? "";
}

/** The column, by name. */
export function getColumn(table: CgTable, name: string): CgColumn | undefined {
  return table.columns.find((c) => c.name === name);
}

/** The single auto-increment integer primary key, if the table has one. */
export function autoIncrementPk(table: CgTable): CgColumn | undefined {
  if (table.primaryKey.length !== 1) return undefined;
  const col = getColumn(table, table.primaryKey[0] ?? "");
  return col && col.autoIncrement && isIntegerType(col.type) ? col : undefined;
}

/** The foreign key that uses exactly this one column, if any. */
export function singleColumnFk(table: CgTable, column: string): CgForeignKey | undefined {
  return table.foreignKeys.find((fk) => fk.columns.length === 1 && fk.columns[0] === column);
}

const tableIndex = new WeakMap<CgSchema, Map<string, CgTable>>();

export function tableById(schema: CgSchema, id: string): CgTable | undefined {
  let index = tableIndex.get(schema);
  if (!index) {
    index = new Map(schema.tables.map((t) => [t.id, t]));
    tableIndex.set(schema, index);
  }
  return index.get(id);
}
