import { exportToSql } from "@/lib/exporter/sql-dbml-json-exporter";
import { type Diagram } from "@/lib/types";
import { tableById } from "./schema";
import { type CgForeignKey, type CgSchema, type CgTable, type RefAction } from "./types";

// Raw-SQL migrations (TypeORM, MikroORM, Doctrine, Drizzle, golang-migrate) reuse the
// diagram's SQL exporter so the DDL matches the "Export → SQL" output exactly.

export interface TableSql {
  /** CREATE TYPE / CREATE TABLE / CREATE INDEX / COMMENT statements, in order. */
  up: string[];
  /** Statements that undo `up`, in order. */
  down: string[];
}

function splitStatements(sql: string, diagram: Diagram): string[] {
  const parts = diagram.dbType === "mssql" ? sql.split(/^\s*GO\s*$/gim) : splitOnSemicolons(sql);
  return parts
    .map((stmt) =>
      stmt
        .split("\n")
        .filter((line) => !/^\s*--/.test(line))
        .join("\n")
        .trim()
        .replace(/;\s*$/, "")
    )
    .filter((stmt) => stmt.length > 0);
}

/** Splits on semicolons outside quotes and comments. */
function splitOnSemicolons(sql: string): string[] {
  const out: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (quote) {
      current += ch;
      if (ch === quote) {
        if (sql[i + 1] === quote) {
          current += sql[++i];
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (ch === "-" && sql[i + 1] === "-") {
      const end = sql.indexOf("\n", i);
      const stop = end === -1 ? sql.length : end;
      current += sql.slice(i, stop);
      i = stop - 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ";") {
      out.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) out.push(current);
  return out;
}

function quoteIdent(diagram: Diagram, name: string): string {
  switch (diagram.dbType) {
    case "mysql":
      return `\`${name.replace(/`/g, "``")}\``;
    case "mssql":
      return `[${name.replace(/]/g, "]]")}]`;
    default:
      return `"${name.replace(/"/g, '""')}"`;
  }
}

function qualifiedName(diagram: Diagram, table: CgTable): string {
  return table.schema && !(diagram.dbType === "mssql" && table.schema.toLowerCase() === "dbo")
    ? `${quoteIdent(diagram, table.schema)}.${quoteIdent(diagram, table.name)}`
    : quoteIdent(diagram, table.name);
}

const IDENT = '(?:`[^`]+`|"[^"]+"|\\[[^\\]]+\\]|\\w+)';
const QUALIFIED = `(${IDENT}(?:\\.${IDENT})*)`;
const OWNER_PATTERNS: RegExp[] = [
  new RegExp(`^CREATE\\s+TABLE\\s+${QUALIFIED}`, "i"),
  new RegExp(`^CREATE\\s+(?:UNIQUE\\s+)?(?:(?:NON)?CLUSTERED\\s+)?(?:FULLTEXT\\s+|SPATIAL\\s+)?INDEX\\s+${IDENT}\\s+ON\\s+${QUALIFIED}`, "i"),
  new RegExp(`^COMMENT\\s+ON\\s+TABLE\\s+${QUALIFIED}`, "i"),
];
const COLUMN_COMMENT = new RegExp(`^COMMENT\\s+ON\\s+COLUMN\\s+${QUALIFIED}`, "i");
const CREATE_TYPE = new RegExp(`^CREATE\\s+TYPE\\s+${QUALIFIED}`, "i");
const MSSQL_PROPERTY_TABLE = /@level1name\s*=\s*N?'((?:[^']|'')*)'/i;

/** Splits a.b."c d" into its unquoted parts. */
function identParts(qualified: string): string[] {
  return (qualified.match(new RegExp(IDENT, "g")) ?? []).map((p) =>
    p.replace(/^[`"[]|[`"\]]$/g, "").replace(/""/g, '"').replace(/``/g, "`").replace(/]]/g, "]")
  );
}

/**
 * Exports the whole diagram once and assigns each statement to its table, instead of one
 * export per table (a DBML parse each, minutes on thousands of tables). Returns null when a
 * statement cannot be assigned or names are ambiguous; callers then export per table.
 */
function bulkTableStatements(diagram: Diagram, withForeignKeys: boolean): Map<string, string[]> | null {
  const nodes = diagram.data.nodes.filter((n) => !n.data.isDeleted);
  const byName = new Map<string, string>();
  for (const node of nodes) {
    const key = node.data.label.toLowerCase();
    if (byName.has(key)) return null;
    byName.set(key, node.id);
  }
  // Enum types are named <table>_<column>_enum by the exporter
  const enumOwner = new Map<string, string>();
  for (const node of nodes) {
    for (const col of node.data.columns ?? []) {
      if (col.type.toUpperCase() === "ENUM") enumOwner.set(`${node.data.label}_${col.name}_enum`.toLowerCase(), node.id);
    }
  }
  const live: Diagram = {
    ...diagram,
    data: { ...diagram.data, nodes, edges: withForeignKeys ? diagram.data.edges : [] },
  };
  const statements = splitStatements(exportToSql(live, { exportForeignKeyConstraint: withForeignKeys }), diagram);
  const result = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const stmt of statements) {
    let owner: string | undefined;
    for (const pattern of OWNER_PATTERNS) {
      const m = stmt.match(pattern);
      if (m) {
        owner = byName.get((identParts(m[1] ?? "").pop() ?? "").toLowerCase());
        break;
      }
    }
    if (!owner) {
      const m = stmt.match(COLUMN_COMMENT);
      if (m) {
        const parts = identParts(m[1] ?? "");
        owner = byName.get((parts[parts.length - 2] ?? "").toLowerCase());
      }
    }
    if (!owner) {
      const m = stmt.match(CREATE_TYPE);
      if (m) owner = enumOwner.get((identParts(m[1] ?? "").pop() ?? "").toLowerCase());
    }
    if (!owner && diagram.dbType === "mssql") {
      const m = stmt.match(MSSQL_PROPERTY_TABLE);
      if (m) owner = byName.get((m[1] ?? "").replace(/''/g, "'").toLowerCase());
    }
    if (!owner) return null;
    result.get(owner)?.push(stmt);
  }
  return result;
}

const bulkCache = new WeakMap<Diagram, Map<boolean, Map<string, string[]> | null>>();

function cachedBulk(diagram: Diagram, withForeignKeys: boolean): Map<string, string[]> | null {
  let perFlag = bulkCache.get(diagram);
  if (!perFlag) {
    perFlag = new Map();
    bulkCache.set(diagram, perFlag);
  }
  if (!perFlag.has(withForeignKeys)) perFlag.set(withForeignKeys, bulkTableStatements(diagram, withForeignKeys));
  return perFlag.get(withForeignKeys) ?? null;
}

/** Statements of a SQLite export that belong to one table (CREATE TABLE and its indexes). */
function sqliteStatementsFor(statements: string[], name: string): string[] {
  const quoted = `"${name.replace(/"/g, '""')}"`;
  return statements.filter(
    (stmt) =>
      stmt.startsWith(`CREATE TABLE ${quoted} (`) ||
      (/^CREATE\s+(UNIQUE\s+)?INDEX/i.test(stmt) && stmt.includes(` ON ${quoted} (`))
  );
}

/**
 * DDL that creates one table and the statements that drop it. Foreign keys are added
 * separately with ALTER TABLE, except on SQLite, which only declares them inline.
 */
export function tableSql(diagram: Diagram, table: CgTable, sqliteForeignKeys = false): TableSql {
  const node = diagram.data.nodes.find((n) => n.id === table.id);
  if (!node) return { up: [], down: [] };
  const inlineForeignKeys = diagram.dbType === "sqlite" && sqliteForeignKeys;
  let up = cachedBulk(diagram, inlineForeignKeys)?.get(node.id);
  if (!up) {
    if (inlineForeignKeys) {
      const edges = diagram.data.edges.filter((e) => e.source === node.id);
      const targets = diagram.data.nodes.filter((n) => n.id !== node.id && edges.some((e) => e.target === n.id));
      const scoped: Diagram = { ...diagram, data: { ...diagram.data, nodes: [node, ...targets], edges } };
      up = sqliteStatementsFor(
        splitStatements(exportToSql(scoped, { exportForeignKeyConstraint: true }), diagram),
        node.data.label
      );
    } else {
      const single: Diagram = { ...diagram, data: { ...diagram.data, nodes: [node], edges: [] } };
      up = splitStatements(exportToSql(single, { exportForeignKeyConstraint: false }), diagram);
    }
  }

  const down = [`DROP TABLE ${qualifiedName(diagram, table)}`];
  if (diagram.dbType === "postgres") {
    for (const stmt of up) {
      const match = stmt.match(/^CREATE\s+TYPE\s+((?:"[^"]+"|[\w]+)(?:\.(?:"[^"]+"|[\w]+))?)\s+AS/i);
      if (match) down.push(`DROP TYPE ${match[1]}`);
    }
  }
  return { up, down };
}

const SQL_ACTION: Record<RefAction, string> = {
  CASCADE: "CASCADE",
  "SET NULL": "SET NULL",
  RESTRICT: "RESTRICT",
  "NO ACTION": "NO ACTION",
  "SET DEFAULT": "SET DEFAULT",
};

/** A readable default constraint name for frameworks that ask for one. */
export function foreignKeyName(fk: CgForeignKey): string {
  return fk.constraintName ?? `fk_${fk.table}_${fk.columns.join("_")}`.replace(/[^A-Za-z0-9_]/g, "_");
}

/**
 * ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY statements, written from the resolved schema
 * rather than through the DBML exporter (which is very slow with thousands of references).
 * Every constraint is named so down migrations can drop it. SQLite declares keys inline.
 */
export function foreignKeySql(diagram: Diagram, schema: CgSchema): TableSql {
  if (diagram.dbType === "sqlite") return { up: [], down: [] };
  const q = (name: string) => quoteIdent(diagram, name);
  const up: string[] = [];
  const down: string[] = [];
  for (const fk of schema.foreignKeys) {
    const table = tableById(schema, fk.tableId);
    const ref = tableById(schema, fk.refTableId);
    if (!table || !ref) continue;
    const name = q(foreignKeyName(fk));
    // SQL Server has no RESTRICT; NO ACTION is its equivalent
    const action = (a: RefAction) => (diagram.dbType === "mssql" && a === "RESTRICT" ? "NO ACTION" : SQL_ACTION[a]);
    let stmt = `ALTER TABLE ${qualifiedName(diagram, table)} ADD CONSTRAINT ${name} FOREIGN KEY (${fk.columns.map(q).join(", ")}) REFERENCES ${qualifiedName(diagram, ref)} (${fk.refColumns.map(q).join(", ")})`;
    if (fk.onDelete) stmt += ` ON DELETE ${action(fk.onDelete)}`;
    if (fk.onUpdate) stmt += ` ON UPDATE ${action(fk.onUpdate)}`;
    up.push(stmt);
    down.push(
      diagram.dbType === "mysql"
        ? `ALTER TABLE ${qualifiedName(diagram, table)} DROP FOREIGN KEY ${name}`
        : `ALTER TABLE ${qualifiedName(diagram, table)} DROP CONSTRAINT ${name}`
    );
  }
  return { up, down: down.reverse() };
}

/** Every table plus every foreign key, as one ordered statement list (golang-migrate, Drizzle). */
export function schemaSql(
  diagram: Diagram,
  schema: CgSchema,
  includeForeignKeys: boolean
): TableSql {
  const up: string[] = [];
  const downBlocks: string[][] = [];
  for (const table of schema.tables) {
    const sql = tableSql(diagram, table, includeForeignKeys);
    up.push(...sql.up);
    downBlocks.push(sql.down);
  }
  const down = downBlocks.reverse().flat();
  if (includeForeignKeys) {
    const fks = foreignKeySql(diagram, schema);
    up.push(...fks.up);
    down.unshift(...fks.down);
  }
  return { up, down };
}
