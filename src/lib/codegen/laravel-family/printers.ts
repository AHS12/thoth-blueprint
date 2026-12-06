// Printers that turn the Laravel-style blueprint model into PHP, Go and Rust source.

import { toPascalCase, toSnakeCase } from "../core/naming";
import { dq, sq } from "../core/text";
import { type BpArg, type BpCall, type BpStatement } from "./blueprint";

export interface PrintState {
  /** A raw SQL default/expression was printed; the file needs the raw helper import. */
  usesRaw: boolean;
}

export interface BpPrinter {
  label: string;
  supports(method: string): boolean;
  /** Lines for one statement, without indentation. */
  print(stmt: BpStatement, state: PrintState): string[];
}

const isTableLevel = (stmt: BpStatement) => stmt.column === undefined;

function argStrings(arg: BpArg | undefined): string[] {
  if (!arg) return [];
  if (arg.kind === "strings") return arg.value;
  if (arg.kind === "string") return [arg.value];
  return [];
}

function todo(label: string, call: BpCall): string {
  const args = call.args
    .map((a) =>
      a.kind === "strings" ? `[${a.value.join(", ")}]` : "value" in a ? String(a.value) : "null"
    )
    .join(", ");
  return `TODO: ${label} has no equivalent of ${call.method}(${args})`;
}

// --- Laravel (PHP) ----------------------------------------------------------

function phpArg(arg: BpArg | undefined, state: PrintState): string {
  if (!arg) return "";
  switch (arg.kind) {
    case "string":
      return sq(arg.value);
    case "number":
      return String(arg.value);
    case "boolean":
      return arg.value ? "true" : "false";
    case "null":
      return "null";
    case "strings":
      return arg.value.length === 1 ? sq(arg.value[0] ?? "") : `[${arg.value.map(sq).join(", ")}]`;
    case "raw":
      state.usesRaw = true;
      return `DB::raw(${sq(arg.value)})`;
  }
}

export const laravelPhpPrinter: BpPrinter = {
  label: "Laravel",
  supports: () => true,
  print(stmt, state) {
    const chain = stmt.calls
      .map((c) => `->${c.method === "tableComment" ? "comment" : c.method}(${c.args.map((a) => phpArg(a, state)).join(", ")})`)
      .join("");
    return [`$table${chain};`];
  },
};

// --- Laravel Go -------------------------------------------------------------

const GO_NAMES: Record<string, string> = {
  id: "ID",
  foreignId: "ForeignID",
  uuid: "UUID",
  json: "JSON",
  timeTz: "TimeTZ",
};

function goArg(arg: BpArg | undefined, state: PrintState, rawCall: string): string {
  if (!arg) return "";
  switch (arg.kind) {
    case "string":
      return dq(arg.value);
    case "number":
      return String(arg.value);
    case "boolean":
      return arg.value ? "true" : "false";
    case "null":
      return "nil";
    case "strings":
      return arg.value.map(dq).join(", ");
    case "raw":
      state.usesRaw = true;
      return `${rawCall}(${dq(arg.value)})`;
  }
}

const LARAVEL_GO_UNSUPPORTED = new Set(["dateTimeTz", "timestampTz", "onDelete", "onUpdate"]);

export const laravelGoPrinter: BpPrinter = {
  label: "Laravel Go",
  supports: (m) => !LARAVEL_GO_UNSUPPORTED.has(m),
  print(stmt, state) {
    const out: string[] = [];
    const todos: string[] = [];
    const calls = [...stmt.calls];
    const name = (m: string) => GO_NAMES[m] ?? toPascalCase(m);
    const arg = (a: BpArg | undefined) => goArg(a, state, "db.Raw");

    // Table-level foreign key: Foreign(cols...).References(table, refCols...).Name(n)
    if (calls[0]?.method === "foreign") {
      const { cols, fkName, refs, onTable, rest } = foreignParts(calls);
      let line = `table.Foreign(${arg(cols)}).References(${arg(onTable)}, ${arg(refs)})`;
      if (fkName) line += `.Name(${arg(fkName)})`;
      line += rest.map((c) => (laravelGoPrinter.supports(c.method) ? `.${name(c.method)}()` : (todos.push(todo("Laravel Go", c)), ""))).join("");
      out.push(line);
      return withTodos(out, todos);
    }

    let line = "table";
    for (const c of calls) {
      if (!laravelGoPrinter.supports(c.method)) {
        todos.push(todo("Laravel Go", c));
        continue;
      }
      switch (c.method) {
        case "string":
        case "char":
          line += `.${name(c.method)}(${arg(c.args[0])})`;
          if (c.args[1]) line += `.Length(${arg(c.args[1])})`;
          break;
        case "decimal":
          line += `.Decimal(${arg(c.args[0])}, ${c.args[1] ? arg(c.args[1]) : "8"}, ${c.args[2] ? arg(c.args[2]) : "2"})`;
          break;
        case "index":
        case "unique":
        case "primary":
          if (isTableLevel(stmt)) {
            line += `.${name(c.method)}(${arg(c.args[0])})`;
            if (c.args[1]) line += `.Name(${arg(c.args[1])})`;
          } else {
            line += `.${name(c.method)}()`;
          }
          break;
        case "constrained":
          line += `.References(${c.args.map(arg).join(", ")})`;
          break;
        case "tableComment":
          line += `.Comment(${arg(c.args[0])})`;
          break;
        default:
          line += `.${name(c.method)}(${c.args.map(arg).join(", ")})`;
      }
    }
    out.push(line);
    return withTodos(out, todos);
  },
};

// --- Goravel ----------------------------------------------------------------

const GORAVEL_NAMES: Record<string, string> = {
  id: "ID",
  uuid: "Uuid",
  json: "Json",
};

const GORAVEL_UNSUPPORTED = new Set([
  "foreignId",
  "binary",
  "year",
  "set",
  "storedAs",
  "virtualAs",
  "nullOnUpdate",
  "onDelete",
  "onUpdate",
]);

export const goravelPrinter: BpPrinter = {
  label: "Goravel",
  supports: (m) => !GORAVEL_UNSUPPORTED.has(m),
  print(stmt, state) {
    const out: string[] = [];
    const todos: string[] = [];
    const name = (m: string) => GORAVEL_NAMES[m] ?? toPascalCase(m);
    const raw = (a: BpArg | undefined) => a?.kind === "raw";
    const arg = (a: BpArg | undefined) => goArg(a, state, "db.Raw");
    const after: string[] = [];

    if (stmt.calls[0]?.method === "foreign") {
      const { cols, fkName, refs, onTable, rest } = foreignParts(stmt.calls);
      let line = `table.Foreign(${arg(cols)}).References(${arg(refs)}).On(${arg(onTable)})`;
      if (fkName) line += `.Name(${arg(fkName)})`;
      for (const c of rest) {
        if (goravelPrinter.supports(c.method)) line += `.${name(c.method)}()`;
        else todos.push(todo("Goravel", c));
      }
      out.push(line);
      return withTodos(out, todos);
    }

    let line = "table";
    for (const c of stmt.calls) {
      if (!goravelPrinter.supports(c.method) || (c.method === "default" && raw(c.args[0]))) {
        todos.push(todo("Goravel", c));
        continue;
      }
      switch (c.method) {
        case "decimal":
          line += `.Decimal(${arg(c.args[0])})`;
          if (c.args[1]) line += `.Total(${arg(c.args[1])})`;
          if (c.args[2]) line += `.Places(${arg(c.args[2])})`;
          break;
        case "enum":
          line += `.Enum(${arg(c.args[0])}, []any{${arg(c.args[1])}})`;
          break;
        case "column":
          line += `.Column(${c.args.map(arg).join(", ")})`;
          break;
        case "index":
        case "unique":
        case "primary":
          if (isTableLevel(stmt)) {
            line += `.${name(c.method)}(${arg(c.args[0])})`;
            if (c.args[1] && c.method !== "primary") line += `.Name(${arg(c.args[1])})`;
          } else {
            // Goravel only declares indexes on the table: table.Unique("email")
            after.push(`table.${name(c.method)}(${dq(stmt.column ?? "")})`);
          }
          break;
        case "tableComment":
          line += `.Comment(${arg(c.args[0])})`;
          break;
        default:
          line += `.${name(c.method)}(${c.args.map(arg).join(", ")})`;
      }
    }
    out.push(line, ...after);
    return withTodos(out, todos);
  },
};

// --- Laravel Rust -----------------------------------------------------------

const RUST_NAMES: Record<string, string> = {
  enum: "enumeration",
};

function rustArg(arg: BpArg | undefined, state: PrintState): string {
  if (!arg) return "";
  switch (arg.kind) {
    case "string":
      return dq(arg.value);
    case "number":
      return String(arg.value);
    case "boolean":
      return arg.value ? "true" : "false";
    case "null":
      return "None::<String>";
    case "strings":
      return `[${arg.value.map(dq).join(", ")}]`;
    case "raw":
      state.usesRaw = true;
      return `db::raw!(${dq(arg.value)})`;
  }
}

const LARAVEL_RUST_UNSUPPORTED = new Set(["dateTimeTz", "timestampTz", "onDelete", "onUpdate"]);

export const laravelRustPrinter: BpPrinter = {
  label: "Laravel Rust",
  supports: (m) => !LARAVEL_RUST_UNSUPPORTED.has(m),
  print(stmt, state) {
    const out: string[] = [];
    const todos: string[] = [];
    const name = (m: string) => RUST_NAMES[m] ?? toSnakeCase(m);
    const arg = (a: BpArg | undefined) => rustArg(a, state);

    if (stmt.calls[0]?.method === "foreign") {
      const { cols, fkName, refs, onTable, rest } = foreignParts(stmt.calls);
      let line = `table.foreign(${arg(cols)}).references(${arg(onTable)}, ${arg(refs)})`;
      if (fkName) line += `.name(${arg(fkName)})`;
      for (const c of rest) {
        if (laravelRustPrinter.supports(c.method)) line += `.${name(c.method)}()`;
        else todos.push(todo("Laravel Rust", c));
      }
      out.push(`${line};`);
      return withTodos(out, todos);
    }

    let line = "table";
    for (const c of stmt.calls) {
      if (!laravelRustPrinter.supports(c.method)) {
        todos.push(todo("Laravel Rust", c));
        continue;
      }
      switch (c.method) {
        case "string":
        case "char":
          line += `.${c.method}(${arg(c.args[0])})`;
          if (c.args[1]) line += `.length(${arg(c.args[1])})`;
          break;
        case "decimal":
          line += `.decimal(${arg(c.args[0])}, ${c.args[1] ? arg(c.args[1]) : "8"}, ${c.args[2] ? arg(c.args[2]) : "2"})`;
          break;
        case "default":
          if (c.args[0]?.kind === "null") break;
          line += `.default(${arg(c.args[0])})`;
          break;
        case "storedAs":
        case "virtualAs":
          state.usesRaw = true;
          line += `.${name(c.method)}(db::raw!(${dq(argStrings(c.args[0])[0] ?? "")}))`;
          break;
        case "index":
        case "unique":
        case "primary":
          if (isTableLevel(stmt)) {
            line += `.${name(c.method)}(${arg(c.args[0])})`;
            if (c.args[1]) line += `.name(${arg(c.args[1])})`;
          } else {
            line += `.${name(c.method)}()`;
          }
          break;
        case "constrained":
          line += `.references(${arg(c.args[0])})`;
          if (c.args[1]) line += `.column(${arg(c.args[1])})`;
          break;
        case "tableComment":
          line += `.comment(${arg(c.args[0])})`;
          break;
        default:
          line += `.${name(c.method)}(${c.args.map(arg).join(", ")})`;
      }
    }
    out.push(`${line};`);
    return withTodos(out, todos);
  },
};

/** Splits foreign(cols, name?) -> references(refCols) -> on(table) -> actions... */
function foreignParts(calls: BpCall[]) {
  const [first, refs, on, ...rest] = calls;
  return { cols: first?.args[0], fkName: first?.args[1], refs: refs?.args[0], onTable: on?.args[0], rest };
}

function withTodos(lines: string[], todos: string[]): string[] {
  return [...todos.map((t) => `// ${t}`), ...lines];
}
