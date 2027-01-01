import { buildSchema, columnIdFromHandle } from "@/lib/codegen/core/schema";
import { type CgForeignKey } from "@/lib/codegen/core/types";
import { type AppEdge, type AppNode, type CheckConstraint, type Column, type Diagram, type EdgeData, type Index } from "@/lib/types";
import { convertDefault, quoteIdentifier, translateExpression } from "./sqlExpressions";
import { canIndex, displayType, MYSQL_MAX_KEY_CHARS, type NeutralType, readType, writeType } from "./sqlTypes";
import { type ConversionResult, type ConversionWarningCode, type SqlDialect, type TypeChange, type TypeNote } from "./types";

/** Longest table, column, index or constraint name; undefined means no limit. */
const MAX_NAME: Record<SqlDialect, number | undefined> = { mysql: 64, postgres: 63, mssql: 128, sqlite: undefined };
const DEFAULT_SCHEMAS = new Set(["", "public", "dbo"]);

class Warnings {
  private readonly items = new Map<ConversionWarningCode, Set<string>>();

  add(code: ConversionWarningCode, item: string): void {
    const items = this.items.get(code);
    if (items) items.add(item);
    else this.items.set(code, new Set([item]));
  }

  list(): ConversionResult["warnings"] {
    return [...this.items].map(([code, items]) => ({ code, items: [...items] }));
  }
}

/** A name nothing else has, within the target's length limit. Names compare without case. */
function claimName(wanted: string, taken: Set<string>, limit: number | undefined): string {
  let name = limit ? wanted.slice(0, limit) : wanted;
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    const suffix = `_${n}`;
    name = `${limit ? wanted.slice(0, limit - suffix.length) : wanted}${suffix}`;
  }
  taken.add(name.toLowerCase());
  return name;
}

/**
 * The same schema for another relational database: types, defaults, enums, generated columns, checks,
 * indexes and relationships are rewritten for the target, and everything that can't be is reported.
 * Table, column and relationship ids stay the same (it becomes a separate diagram), so notes, zones,
 * positions and relationships need no remapping. The source diagram is not changed.
 */
export function convertSqlDiagram(diagram: Diagram, source: SqlDialect, target: SqlDialect): ConversionResult {
  const warnings = new Warnings();
  const limit = MAX_NAME[target];
  const live = (diagram.data.nodes ?? []).filter((n) => !n.data.isDeleted);
  const tables = live.filter((n) => !n.data.isExternal);
  for (const table of live) if (table.data.isExternal) warnings.add("externalTables", qualified(table));
  const tableIds = new Set(tables.map((t) => t.id));
  const edges = (diagram.data.edges ?? []).filter((e) => tableIds.has(e.source) && tableIds.has(e.target));
  const foreignKeys = buildSchema({ ...diagram, data: { ...diagram.data, nodes: tables, edges } }).foreignKeys;

  const keyColumns = findKeyColumns(tables, foreignKeys);
  const labels = tableNames(tables, target, warnings);
  // PostgreSQL and SQLite keep index names in one list with the table names; the others per table.
  const sharedNames = target === "postgres" || target === "sqlite";
  const takenNames = new Set([...labels.values()].map((label) => label.toLowerCase()));

  const notes = new Map<string, TypeNote>();
  const nodes = tables.map((table): AppNode => {
    const label = labels.get(table.id) ?? table.data.label;
    const typed = table.data.columns.map((column) => ({ column, type: readType(column, source) }));
    const checks: CheckConstraint[] = [];
    let autoIncrement = false;
    if (limit && label.length > limit) warnings.add("longNames", label);

    const columns = typed.map(({ column, type }): Column => {
      const path = `${label}.${column.name}`;
      let isAuto = !!column.isAutoIncrement || /^(BIG|SMALL)?SERIAL$/i.test(column.type.trim());
      const isKey = keyColumns.has(column.id) || isAuto;
      const written = writeType(isAuto && type.kind === "decimal" ? { kind: "integer", bits: 64, unsigned: false } : type, target, isKey);
      if (type.kind === "computed" && isNumericExpression(column.generatedExpression, typed)) {
        Object.assign(written, writeType({ kind: "decimal", precision: 19, scale: 4 }, target, false));
      }
      const next: Column = { id: column.id, name: column.name, type: written.type, nullable: column.nullable ?? true };
      if (written.length !== undefined) next.length = written.length;
      if (written.precision !== undefined) next.precision = written.precision;
      if (written.scale !== undefined) next.scale = written.scale;
      if (written.note) notes.set(column.id, written.note);
      if (column.pk) next.pk = true;
      if (column.isUnique) next.isUnique = true;
      if (column.comment) next.comment = column.comment;

      if (type.kind === "enum" && column.enumValues) {
        if (target === "mysql" || target === "postgres") next.enumValues = column.enumValues;
        else checks.push(enumCheck(label, column, target));
      } else if (type.kind === "set" && target === "mysql" && column.enumValues) {
        next.enumValues = column.enumValues;
      }

      if (column.isGenerated && column.generatedExpression) {
        const expression = translateExpression(column.generatedExpression, source, target, typed);
        if (expression) {
          next.isGenerated = true;
          next.generatedExpression = expression;
          // PostgreSQL only stores generated columns
          next.generatedType = target === "postgres" ? "STORED" : (column.generatedType ?? "VIRTUAL");
        } else {
          warnings.add("generatedRemoved", `${path}: ${column.generatedExpression}`);
        }
      } else if (!isAuto) {
        const result = convertDefault(column.defaultValue, type, target);
        if (result.status === "sequence") isAuto = true;
        else if (result.status === "removed") warnings.add("defaultsRemoved", `${path}: ${String(column.defaultValue)}`);
        else if (result.value !== undefined) next.defaultValue = result.value;
      }

      if (isAuto) {
        if (!autoIncrement && canAutoIncrement(next, table, target)) {
          autoIncrement = true;
          next.isAutoIncrement = true;
        } else {
          warnings.add("autoIncrementRemoved", path);
        }
      }
      if (limit && column.name.length > limit) warnings.add("longNames", path);
      if (next.isUnique && !canIndex(next, target)) {
        delete next.isUnique;
        warnings.add("indexesRemoved", path);
      }
      // SQL Server counts NULL as a value: a second one breaks the constraint
      if (target === "mssql" && next.isUnique && next.nullable && !next.pk) warnings.add("nullableUnique", path);
      if (target === "mysql" && source !== "sqlite" && (type.kind === "datetime" || type.kind === "time")) {
        warnings.add("fractionalSeconds", path);
      }
      return next;
    });

    for (const check of table.data.checkConstraints ?? []) {
      const expression = check.expression && translateExpression(check.expression, source, target, typed);
      if (expression) checks.push({ name: check.name, expression });
      else warnings.add("checksRemoved", `${label}.${check.name}: ${check.expression}`);
    }

    const indices = convertIndexes(table, label, columns, sharedNames ? takenNames : new Set<string>());
    const comment = tableComment(table.data.comment, source);
    const { color, order, isPositionLocked, schema } = table.data;
    if (table.data.partitionInfo) warnings.add("partitionsRemoved", label);
    for (const policy of table.data.policies ?? []) warnings.add("policiesRemoved", `${label}: ${policy.name}`);

    const keepsSchema = (target === "postgres" || target === "mssql") && label === table.data.label && !DEFAULT_SCHEMAS.has((schema ?? "").toLowerCase());
    return {
      ...table,
      data: {
        label,
        columns,
        ...(indices.length ? { indices } : {}),
        ...(comment ? { comment } : {}),
        ...(color ? { color } : {}),
        ...(order !== undefined ? { order } : {}),
        ...(isPositionLocked ? { isPositionLocked } : {}),
        ...(checks.length ? { checkConstraints: checks } : {}),
        ...(keepsSchema && schema ? { schema, qualifiedName: `${schema}.${label}` } : {}),
      },
    };
  });

  function convertIndexes(table: AppNode, label: string, columns: Column[], taken: Set<string>): Index[] {
    const result: Index[] = [];
    for (const index of table.data.indices ?? []) {
      const indexed = index.columns.map((id) => columns.find((c) => c.id === id)).filter((c): c is Column => !!c);
      if (indexed.length === 0) continue;
      const isUnique = !!index.isUnique || index.type === "UNIQUE";
      const special = index.type === "FULLTEXT" || index.type === "SPATIAL";
      // MySQL's limit is on the whole index; four bytes a character
      const characters = indexed.reduce((sum, c) => sum + (/CHAR/i.test(c.type) ? (c.length ?? 0) : 0), 0);
      const tooLong = target === "mysql" && characters > MYSQL_MAX_KEY_CHARS;
      if (special || tooLong || !indexed.every((c) => canIndex(c, target))) {
        warnings.add("indexesRemoved", `${label}.${index.name}`);
        continue;
      }
      const wanted = index.name.trim() || `idx_${label}_${indexed.map((c) => c.name).join("_")}`;
      let name = wanted;
      if (taken.has(wanted.toLowerCase()) || (limit && wanted.length > limit)) {
        name = claimName(`${label}_${wanted}`, taken, limit);
        warnings.add("indexesRenamed", `${label}.${wanted} → ${name}`);
      } else {
        taken.add(wanted.toLowerCase());
      }
      if (target === "mssql" && isUnique && indexed.some((c) => c.nullable && !c.pk)) warnings.add("nullableUnique", `${label}.${name}`);
      result.push({ id: index.id, name, columns: indexed.map((c) => c.id), type: isUnique ? "UNIQUE" : "INDEX", ...(isUnique ? { isUnique: true } : {}) });
    }
    return result;
  }

  // SQL Server and MySQL want both ends of a relationship to have the same type.
  if (target === "mssql" || target === "mysql") matchKeyTypes(nodes, foreignKeys);

  const converted = convertEdges(edges, nodes, foreignKeys, target, limit, warnings);
  const extras = diagram.data.sqlExtras;
  for (const statement of [...(extras?.extensions ?? []), ...(extras?.before ?? []), ...(extras?.after ?? [])]) {
    const text = statement.replace(/\s+/g, " ").trim();
    warnings.add("sqlExtrasRemoved", text.length > 80 ? `${text.slice(0, 80)}…` : text);
  }

  return {
    data: {
      nodes,
      edges: converted,
      notes: diagram.data.notes ?? [],
      zones: diagram.data.zones ?? [],
      drawings: diagram.data.drawings ?? [],
      viewport: diagram.data.viewport,
      isLocked: false,
    },
    tables: nodes.length,
    relationships: foreignKeys.length,
    typeChanges: listTypeChanges(tables, nodes, notes),
    warnings: warnings.list(),
    notes: [],
  };
}

function qualified(table: AppNode): string {
  return table.data.schema ? `${table.data.schema}.${table.data.label}` : table.data.label;
}

/** Ids of columns in a primary key, a unique constraint or index, or either end of a relationship. */
function findKeyColumns(tables: AppNode[], foreignKeys: CgForeignKey[]): Set<string> {
  const ids = new Set<string>();
  const byId = new Map(tables.map((t) => [t.id, t]));
  for (const table of tables) {
    for (const column of table.data.columns) if (column.pk || column.isUnique) ids.add(column.id);
    for (const index of table.data.indices ?? []) if (index.isUnique || index.type === "UNIQUE") index.columns.forEach((id) => ids.add(id));
  }
  const addNamed = (tableId: string, names: string[]) => {
    for (const column of byId.get(tableId)?.data.columns ?? []) if (names.includes(column.name.trim())) ids.add(column.id);
  };
  for (const fk of foreignKeys) {
    addNamed(fk.tableId, fk.columns);
    addNamed(fk.refTableId, fk.refColumns);
  }
  return ids;
}

/**
 * MySQL and SQLite have no schemas, and the PostgreSQL export writes names without one, so
 * sales.orders and archive.orders need different names there.
 */
function tableNames(tables: AppNode[], target: SqlDialect, warnings: Warnings): Map<string, string> {
  const count = new Map<string, number>();
  for (const table of tables) {
    const key = table.data.label.toLowerCase();
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  const hasSchemas = target === "mssql";
  // Names used once are taken first, so a new name never pushes one of them aside.
  const taken = new Set([...count].filter(([, uses]) => uses === 1).map(([name]) => name));
  const names = new Map<string, string>();
  for (const table of tables) {
    const { label, schema } = table.data;
    if (hasSchemas || count.get(label.toLowerCase()) === 1 || (!taken.has(label.toLowerCase()) && DEFAULT_SCHEMAS.has((schema ?? "").toLowerCase()))) {
      names.set(table.id, label);
      taken.add(label.toLowerCase());
      continue;
    }
    const name = claimName(schema ? `${schema}_${label}` : label, taken, MAX_NAME[target]);
    names.set(table.id, name);
    if (name !== label) warnings.add("tablesRenamed", `${qualified(table)} → ${name}`);
  }
  return names;
}

/** SQL Server and SQLite have no ENUM: the allowed values become a check constraint. */
function enumCheck(label: string, column: Column, target: SqlDialect): CheckConstraint {
  const values = (column.enumValues ?? "")
    .split(",")
    .map((v) => v.trim().replace(/^'(.*)'$/, "$1"))
    .filter(Boolean)
    .map((v) => `'${v.replace(/'/g, "''")}'`);
  return { name: `chk_${label}_${column.name}`, expression: `${quoteIdentifier(column.name, target)} IN (${values.join(", ")})` };
}

/** A computed column over numbers only is a number; SQL Server's scripts don't say. */
function isNumericExpression(expression: string | undefined, columns: ReadonlyArray<{ column: Column; type: NeutralType }>): boolean {
  if (!expression || expression.includes("'")) return false;
  const words = (expression.match(/[A-Za-z_]\w*/g) ?? []).map((w) => w.toLowerCase());
  const used = words.map((w) => columns.find((c) => c.column.name.toLowerCase() === w));
  return used.length > 0 && used.every((c) => c && ["integer", "decimal", "money", "float"].includes(c.type.kind));
}

function canAutoIncrement(column: Column, table: AppNode, target: SqlDialect): boolean {
  if (!/INT/i.test(column.type)) return false;
  const isOnlyKey = !!column.pk && table.data.columns.filter((c) => c.pk).length === 1;
  if (target === "sqlite") return isOnlyKey;
  // MySQL counts up only a column that starts a key
  if (target === "mysql") {
    const firstKey = table.data.columns.find((c) => c.pk);
    return firstKey?.id === column.id || !!column.isUnique || (table.data.indices ?? []).some((i) => i.columns[0] === column.id);
  }
  return true;
}

/** The MySQL importer appends the engine and charset to the table's comment; they mean nothing elsewhere. */
function tableComment(comment: string | undefined, source: SqlDialect): string {
  if (!comment || source !== "mysql") return comment ?? "";
  return comment.replace(/(?:^|\s*\|\s*)(?:(?:ENGINE|CHARSET|COLLATE)=\w+(?:;\s*)?)+$/, "").trim();
}

function matchKeyTypes(nodes: AppNode[], foreignKeys: CgForeignKey[]): void {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const find = (tableId: string, name: string | undefined) => byId.get(tableId)?.data.columns.find((c) => c.name.trim() === name);
  // A key that is itself a reference passes its type on, so repeat until nothing changes (or a cycle shows).
  for (let pass = 0, changed = true; changed && pass < 10; pass++) {
    changed = false;
    for (const fk of foreignKeys) {
      fk.columns.forEach((name, i) => {
        const child = find(fk.tableId, name);
        const parent = find(fk.refTableId, fk.refColumns[i]);
        if (!child || !parent || child === parent || child.isAutoIncrement) return;
        if (child.type === parent.type && child.length === parent.length && child.precision === parent.precision && child.scale === parent.scale) return;
        child.type = parent.type;
        for (const field of ["length", "precision", "scale"] as const) {
          const value = parent[field];
          if (value === undefined) delete child[field];
          else child[field] = value;
        }
        changed = true;
      });
    }
  }
}

function convertEdges(
  edges: AppEdge[],
  nodes: AppNode[],
  foreignKeys: CgForeignKey[],
  target: SqlDialect,
  limit: number | undefined,
  warnings: Warnings,
): AppEdge[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const columnNames = (tableId: string, names: string[] | undefined, handle: string | null | undefined): string[] => {
    const columns = byId.get(tableId)?.data.columns ?? [];
    const listed = names?.map((n) => columns.find((c) => c.name.trim() === n.trim() || c.id === n)?.name.trim());
    if (listed?.length && listed.every((n): n is string => !!n)) return listed;
    const id = columnIdFromHandle(handle);
    return columns.filter((c) => c.id === id).map((c) => c.name.trim());
  };
  const isBlocked = (edge: AppEdge): boolean =>
    blocked.size > 0 &&
    (blocked.has(routeKey(edge.source, edge.target, columnNames(edge.source, edge.data?.sourceColumns, edge.sourceHandle))) ||
      blocked.has(routeKey(edge.target, edge.source, columnNames(edge.target, edge.data?.targetColumns, edge.targetHandle))));
  const endsOf = (edge: AppEdge) => `${byId.get(edge.source)?.data.label} – ${byId.get(edge.target)?.data.label}`;
  const blocked = target === "mssql" ? repeatedCascades(foreignKeys) : new Set<string>();
  // Constraint names are shared by the whole database, except in PostgreSQL. One key can be several edges.
  const taken = new Set<string>();
  const renamed = new Map<string, string>();

  return edges.map((edge): AppEdge => {
    if (!edge.data) return { ...edge };
    const data: EdgeData = { ...edge.data };
    if (data.constraintName) {
      const constraint = data.constraintName;
      const key = `${edge.source}|${edge.target}|${constraint}|${(data.sourceColumns ?? [edge.sourceHandle]).join(",")}`;
      let name = renamed.get(key);
      if (!name) {
        name = target === "postgres" ? constraint.slice(0, limit) : claimName(constraint, taken, limit);
        renamed.set(key, name);
      }
      data.constraintName = name;
    }
    for (const action of ["onDelete", "onUpdate"] as const) {
      const value = data[action]?.toUpperCase();
      if (!value) continue;
      if (target === "mysql" && value === "SET DEFAULT") {
        data[action] = "NO ACTION";
        warnings.add("setDefaultRemoved", endsOf(edge));
      } else if (target === "mssql" && value === "RESTRICT") {
        // SQL Server's NO ACTION is the same rule
        data[action] = "NO ACTION";
      }
    }
    if (target === "mysql" || target === "mssql") followKeyOrder(data, byId.get(edge.target));
    if (isBlocked(edge)) {
      let removed = false;
      for (const action of ["onDelete", "onUpdate"] as const) {
        if (!isCascading(data[action])) continue;
        data[action] = "NO ACTION";
        removed = true;
      }
      if (removed) warnings.add("cascadeRemoved", data.constraintName ? `${endsOf(edge)} (${data.constraintName})` : endsOf(edge));
    }
    return { ...edge, data };
  });
}

const isCascading = (action: string | undefined): boolean => /^(CASCADE|SET NULL|SET DEFAULT)$/i.test(action ?? "");

/** MySQL and SQL Server want a composite relationship to list its columns in the order of the key it points at. */
function followKeyOrder(data: EdgeData, parent: AppNode | undefined): void {
  const { sourceColumns, targetColumns } = data;
  if (!parent || !sourceColumns || !targetColumns || targetColumns.length < 2 || sourceColumns.length !== targetColumns.length) return;
  const key = parent.data.columns.filter((c) => c.pk).map((c) => c.name);
  const pairs = targetColumns.map((name, i) => ({ child: sourceColumns[i] ?? "", parent: name, at: key.indexOf(name) }));
  if (pairs.some((p) => p.at < 0)) return;
  pairs.sort((a, b) => a.at - b.at);
  data.sourceColumns = pairs.map((p) => p.child);
  data.targetColumns = pairs.map((p) => p.parent);
}

const routeKey = (child: string, parent: string, columns: string[]): string => `${child}|${parent}|${columns.join(",")}`;

/**
 * SQL Server rejects a cascade that can reach a table by two routes or loop back. Relationships are
 * added one by one, and those that would complete a second route are returned (as route keys).
 */
function repeatedCascades(foreignKeys: CgForeignKey[]): Set<string> {
  const blocked = new Set<string>();
  const children = new Map<string, Set<string>>();
  const parents = new Map<string, Set<string>>();
  const reach = (starts: Iterable<string>, links: Map<string, Set<string>>): Set<string> => {
    const seen = new Set(starts);
    const stack = [...seen];
    while (stack.length) {
      for (const next of links.get(stack.pop() ?? "") ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    return seen;
  };
  for (const fk of foreignKeys) {
    if (!isCascading(fk.onDelete) && !isCascading(fk.onUpdate)) continue;
    // Tables that cascade into the parent, and tables that already reach anything the child cascades
    // into: a table in both would get a second route.
    const above = reach([fk.refTableId], parents);
    const reachesBelow = reach(reach([fk.tableId], children), parents);
    if ([...above].some((id) => reachesBelow.has(id))) {
      blocked.add(routeKey(fk.tableId, fk.refTableId, fk.columns));
      continue;
    }
    if (!children.has(fk.refTableId)) children.set(fk.refTableId, new Set());
    children.get(fk.refTableId)?.add(fk.tableId);
    if (!parents.has(fk.tableId)) parents.set(fk.tableId, new Set());
    parents.get(fk.tableId)?.add(fk.refTableId);
  }
  return blocked;
}

export function listTypeChanges(before: AppNode[], after: AppNode[], notes: ReadonlyMap<string, TypeNote> = new Map()): TypeChange[] {
  const originals = new Map(before.flatMap((t) => t.data.columns.map((c) => [`${t.id}|${c.id}`, c] as const)));
  const groups = new Map<string, TypeChange>();
  for (const table of after) {
    for (const column of table.data.columns) {
      const original = originals.get(`${table.id}|${column.id}`);
      if (!original) continue;
      const from = displayType(original);
      const to = displayType(column);
      const note = notes.get(column.id);
      if (from.toLowerCase() === to.toLowerCase() && !note) continue;
      const key = `${from}|${to}|${note ?? ""}`;
      const path = `${table.data.label}.${original.name}`;
      const group = groups.get(key);
      if (group) group.columns.push(path);
      else groups.set(key, { from, to, ...(note ? { note } : {}), columns: [path] });
    }
  }
  // What needs a look comes first, then the most common changes.
  return [...groups.values()].sort((a, b) => Number(!!b.note) - Number(!!a.note) || b.columns.length - a.columns.length);
}
