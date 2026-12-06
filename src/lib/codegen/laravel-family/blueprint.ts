// A language-neutral model of a Laravel-style schema builder migration.
// Laravel (PHP), Goravel, Laravel Go and Laravel Rust share the same fluent
// `table.column(...).modifier()` design; each one only needs a printer.

import { autoIncrementPk, getColumn, isIntegerType } from "../core/schema";
import { type CgColumn, type CgForeignKey, type CgTable, type RefAction } from "../core/types";

export type BpArg =
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  | { kind: "null" }
  | { kind: "strings"; value: string[] }
  /** A raw SQL expression, e.g. DB::raw('gen_random_uuid()'). */
  | { kind: "raw"; value: string };

export interface BpCall {
  /** Laravel (PHP) method name in camelCase; printers translate it. */
  method: string;
  args: BpArg[];
}

/** One statement on the table builder: `$table->first(...)->chain(...)...;` */
export interface BpStatement {
  calls: BpCall[];
  /** Set when this statement defines a column. */
  column?: string;
}

export interface BpTable {
  table: CgTable;
  statements: BpStatement[];
  /** Foreign keys that must be added in a later migration (cycles or `separateForeignKeys`). */
  laterForeignKeys: CgForeignKey[];
}

export interface BlueprintOptions {
  /** Emit foreign-key constraints at all. */
  foreignKeys: boolean;
  /** Add `id()` / `timestamps()` when the table has no primary key / timestamp columns. */
  addConventions: boolean;
  /** Methods the target does not support; the builder falls back to a close equivalent. */
  supports: (method: string) => boolean;
}

const str = (value: string): BpArg => ({ kind: "string", value });
const num = (value: number): BpArg => ({ kind: "number", value });
const strs = (value: string[]): BpArg => ({ kind: "strings", value });
const call = (method: string, ...args: BpArg[]): BpCall => ({ method, args });

const INT_METHODS: Record<"tinyInt" | "smallInt" | "int" | "bigInt", [string, string]> = {
  tinyInt: ["tinyInteger", "tinyIncrements"],
  smallInt: ["smallInteger", "smallIncrements"],
  int: ["integer", "increments"],
  bigInt: ["bigInteger", "bigIncrements"],
};

const TIMESTAMP_TYPES = new Set(["timestamp", "dateTime", "dateTimeTz"]);

function isTimestampsPair(table: CgTable): boolean {
  const created = getColumn(table, "created_at");
  const updated = getColumn(table, "updated_at");
  return (
    !!created &&
    !!updated &&
    TIMESTAMP_TYPES.has(created.type) &&
    TIMESTAMP_TYPES.has(updated.type) &&
    created.nullable &&
    updated.nullable &&
    !created.default &&
    !updated.default &&
    !created.comment &&
    !updated.comment
  );
}

function isSoftDeletes(col: CgColumn): boolean {
  return (
    col.name === "deleted_at" &&
    TIMESTAMP_TYPES.has(col.type) &&
    col.nullable &&
    !col.default &&
    !col.comment
  );
}

/** Builds the schema-builder statements for one table. */
export function buildBlueprint(table: CgTable, opts: BlueprintOptions): BpTable {
  const statements: BpStatement[] = [];
  const pk = autoIncrementPk(table);
  const timestampsPair = isTimestampsPair(table);
  const fkInline = (fk: CgForeignKey) => opts.foreignKeys && !fk.deferred;
  const handledFks = new Set<CgForeignKey>();

  if (table.primaryKey.length === 0 && opts.addConventions && !getColumn(table, "id")) {
    statements.push({ calls: [call("id")], column: "id" });
  }

  for (const col of table.columns) {
    if (timestampsPair && col.name === "updated_at") continue;
    if (timestampsPair && col.name === "created_at") {
      statements.push({ calls: [call("timestamps")] });
      continue;
    }
    if (isSoftDeletes(col)) {
      statements.push({ calls: [call("softDeletes")], column: col.name });
      continue;
    }

    // Auto-increment primary key
    if (pk && col === pk && isIntegerType(col.type)) {
      const method = INT_METHODS[col.type as keyof typeof INT_METHODS][1];
      const first =
        method === "bigIncrements" && col.name === "id" && opts.supports("id")
          ? call("id")
          : call(method, str(col.name));
      statements.push({ calls: withComment([first], col), column: col.name });
      continue;
    }

    // foreignId('user_id')->constrained('users')
    const fk = table.foreignKeys.find((f) => f.columns.length === 1 && f.columns[0] === col.name);
    if (
      fk &&
      col.type === "bigInt" &&
      !col.pk &&
      !col.default &&
      !col.generated &&
      opts.supports("foreignId")
    ) {
      const calls = [call("foreignId", str(col.name))];
      if (col.nullable) calls.push(call("nullable"));
      if (col.unique) calls.push(call("unique"));
      if (col.comment) calls.push(call("comment", str(col.comment)));
      // An unsigned big integer, matching id(); the constraint is added later when deferred.
      if (fkInline(fk)) {
        calls.push(
          fk.refColumns[0] === "id"
            ? call("constrained", str(fk.refTable))
            : call("constrained", str(fk.refTable), str(fk.refColumns[0] ?? "id"))
        );
        calls.push(...actionCalls(fk, opts));
        handledFks.add(fk);
      }
      statements.push({ calls, column: col.name });
      continue;
    }

    statements.push({ calls: columnCalls(col, table, opts), column: col.name });
  }

  if (table.primaryKey.length > 1) {
    statements.push({ calls: [call("primary", strs(table.primaryKey))] });
  }

  if (table.primaryKey.length === 0 && opts.addConventions && !timestampsPair) {
    const hasTimestamps = table.columns.some((c) => c.name === "created_at" || c.name === "updated_at");
    if (!hasTimestamps) statements.push({ calls: [call("timestamps")] });
  }

  for (const index of table.indexes) {
    statements.push({ calls: [call(index.unique ? "unique" : "index", strs(index.columns), str(index.name))] });
  }

  const laterForeignKeys: CgForeignKey[] = [];
  if (opts.foreignKeys) {
    for (const fk of table.foreignKeys) {
      if (handledFks.has(fk)) continue;
      if (fk.deferred) {
        laterForeignKeys.push(fk);
        continue;
      }
      statements.push({ calls: foreignCalls(fk, opts) });
    }
  }

  if (table.comment && opts.supports("tableComment")) {
    statements.push({ calls: [call("tableComment", str(table.comment))] });
  }

  return { table, statements, laterForeignKeys };
}

function withComment(calls: BpCall[], col: CgColumn): BpCall[] {
  if (col.comment) calls.push(call("comment", str(col.comment)));
  return calls;
}

function columnCalls(col: CgColumn, table: CgTable, opts: BlueprintOptions): BpCall[] {
  const calls: BpCall[] = [typeCall(col, opts)];
  const singlePk = table.primaryKey.length === 1 && col.pk;

  if (col.unsigned && isIntegerType(col.type)) calls.push(call("unsigned"));
  if (col.autoIncrement && !singlePk && isIntegerType(col.type)) calls.push(call("autoIncrement"));
  if (col.generated) {
    calls.push(call(col.generated.stored ? "storedAs" : "virtualAs", str(col.generated.expression)));
  }
  if (col.nullable) calls.push(call("nullable"));
  if (col.default) {
    const d = col.default;
    switch (d.kind) {
      case "string":
        calls.push(call("default", str(d.value)));
        break;
      case "number":
        calls.push(call("default", num(d.value)));
        break;
      case "boolean":
        calls.push(call("default", { kind: "boolean", value: d.value }));
        break;
      case "null":
        // nullable() already defaults to NULL
        break;
      case "expression":
        if (/^CURRENT_TIMESTAMP(\(\))?$|^now\(\)$|^getdate\(\)$/i.test(d.value) && TIMESTAMP_TYPES.has(col.type) && opts.supports("useCurrent")) {
          calls.push(call("useCurrent"));
        } else {
          calls.push(call("default", { kind: "raw", value: d.value }));
        }
        break;
    }
  }
  if (col.unique) calls.push(call("unique"));
  if (singlePk) calls.push(call("primary"));
  if (col.comment) calls.push(call("comment", str(col.comment)));
  return calls;
}

function typeCall(col: CgColumn, opts: BlueprintOptions): BpCall {
  const name = str(col.name);
  const pick = (method: string, fallback: string) => (opts.supports(method) ? method : fallback);
  switch (col.type) {
    case "string":
      return col.length ? call("string", name, num(col.length)) : call("string", name);
    case "char":
      return call(pick("char", "string"), name, ...(col.length ? [num(col.length)] : []));
    case "text":
      return call("text", name);
    case "mediumText":
      return call(pick("mediumText", "text"), name);
    case "longText":
      return call(pick("longText", "text"), name);
    case "tinyInt":
    case "smallInt":
    case "int":
    case "bigInt": {
      const method = INT_METHODS[col.type][0];
      return call(pick(method, "integer"), name);
    }
    case "decimal":
      if (col.precision) {
        return call("decimal", name, num(col.precision), num(col.scale ?? 0));
      }
      return call("decimal", name);
    case "float":
      return call(pick("float", "double"), name);
    case "double":
      return call(pick("double", "float"), name);
    case "boolean":
      return call("boolean", name);
    case "date":
      return call("date", name);
    case "time":
      return call(pick("time", "string"), name);
    case "dateTime":
      return call(pick("dateTime", "timestamp"), name);
    case "dateTimeTz":
      return call(pick("dateTimeTz", pick("timestampTz", "timestamp")), name);
    case "timestamp":
      return call("timestamp", name);
    case "year":
      return call(pick("year", "integer"), name);
    case "json":
      return call(pick("json", "text"), name);
    case "uuid":
      return call(pick("uuid", "string"), name, ...(opts.supports("uuid") ? [] : [num(36)]));
    case "binary":
      if (opts.supports("binary")) return call("binary", name);
      // Goravel has no binary(): fall back to a raw column type
      return call("column", name, str(col.rawType.toLowerCase()));
    case "enum":
      return opts.supports("enum")
        ? call("enum", name, strs(col.enumValues))
        : call("string", name);
    case "set":
      return opts.supports("set")
        ? call("set", name, strs(col.enumValues))
        : call("string", name);
  }
}

const ON_DELETE: Record<RefAction, string> = {
  CASCADE: "cascadeOnDelete",
  "SET NULL": "nullOnDelete",
  RESTRICT: "restrictOnDelete",
  "NO ACTION": "noActionOnDelete",
  "SET DEFAULT": "",
};
const ON_UPDATE: Record<RefAction, string> = {
  CASCADE: "cascadeOnUpdate",
  "SET NULL": "nullOnUpdate",
  RESTRICT: "restrictOnUpdate",
  "NO ACTION": "noActionOnUpdate",
  "SET DEFAULT": "",
};

function actionCalls(fk: CgForeignKey, opts: BlueprintOptions): BpCall[] {
  const calls: BpCall[] = [];
  const add = (action: RefAction | undefined, map: Record<RefAction, string>, generic: string) => {
    if (!action) return;
    const method = map[action];
    if (method && opts.supports(method)) calls.push(call(method));
    else calls.push(call(generic, str(action.toLowerCase())));
  };
  add(fk.onDelete, ON_DELETE, "onDelete");
  add(fk.onUpdate, ON_UPDATE, "onUpdate");
  return calls;
}

/** `$table->foreign([...], name)->references([...])->on('table')->cascadeOnDelete()` */
export function foreignCalls(fk: CgForeignKey, opts: BlueprintOptions): BpCall[] {
  const first = fk.constraintName
    ? call("foreign", strs(fk.columns), str(fk.constraintName))
    : call("foreign", strs(fk.columns));
  return [first, call("references", strs(fk.refColumns)), call("on", str(fk.refTable)), ...actionCalls(fk, opts)];
}

/** Name of the constraint Laravel derives when none is given: {table}_{cols}_foreign. */
export function laravelForeignName(fk: CgForeignKey): string {
  return fk.constraintName ?? `${fk.table}_${fk.columns.join("_")}_foreign`.toLowerCase().replace(/[-.]/g, "_");
}
