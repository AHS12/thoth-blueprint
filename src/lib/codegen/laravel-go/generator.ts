import { GO_RESERVED, modelClassNames, pluralize, toCamelCase, toSnakeCase } from "../core/naming";
import { readmeFile } from "../core/readme";
import { tableRelations } from "../core/relations";
import { first } from "../core/schema";
import { optionBool, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { dq, indent } from "../core/text";
import { type CgColumn, type CgTable, type GeneratedFile } from "../core/types";
import { alignFields, goExportedName, goFieldNames, goFileName, goImports, type GoType } from "../go/common";
import { laravelGoPrinter } from "../laravel-family/printers";
import { laravelStamp, planMigrations } from "../laravel-family/plan";

// --- Migrations ---------------------------------------------------------------

function migrationFile(name: string, fn: string, usesRaw: boolean, body: string): GeneratedFile {
  const imports = ["context", "go.laravel.com/schema", ...(usesRaw ? ["go.laravel.com/db"] : [])];
  return {
    path: `database/migrations/${name}.go`,
    content: `package migrations

${goImports(imports)}func ${fn}(ctx context.Context) error {
${indent(body, "\t")}
}
`,
  };
}

function sequence(calls: string[]): string {
  if (calls.length === 1) return `return ${calls[0]}`;
  return [
    ...calls.slice(0, -1).map((c) => `if err := ${c}; err != nil {\n\treturn err\n}`),
    `return ${calls[calls.length - 1]}`,
  ].join("\n");
}

function migrations(ctx: CodegenContext): GeneratedFile[] {
  const plans = planMigrations(ctx, laravelGoPrinter, optionBool(ctx, "conventions", false), (d) => laravelStamp(d, true));
  const entries: string[] = [];
  const files = plans.map((plan) => {
    const fn = toCamelCase(plan.name.replace(/^[\d_]+/, "")) || "migration";
    entries.push(`\t{Name: ${dq(plan.name)}, Run: ${fn}},`);
    if (plan.kind === "create") {
      return migrationFile(
        plan.name,
        fn,
        plan.state.usesRaw,
        `return schema.Create(ctx, ${dq(plan.table.name)}, func(table *schema.Blueprint) {\n${indent(plan.lines.join("\n"), "\t")}\n})`
      );
    }
    return migrationFile(
      plan.name,
      fn,
      plan.state.usesRaw,
      sequence(
        plan.perTable.map(
          (g) => `schema.Alter(ctx, ${dq(g.table)}, func(table *schema.Blueprint) {\n${indent(g.lines.join("\n"), "\t")}\n})`
        )
      )
    );
  });
  files.push({
    path: "database/migrations/blueprint_migrations.go",
    content: `package migrations

import "go.laravel.com/db"

// Blueprint lists the migrations exported from ThothBlueprint.
// Append them to All: var All = append([]db.Migration{ ... }, Blueprint...)
var Blueprint = []db.Migration{
${entries.join("\n")}
}
`,
  });
  return files;
}

// --- Models -----------------------------------------------------------------

function goType(col: CgColumn): GoType {
  switch (col.type) {
    case "tinyInt":
    case "smallInt":
    case "int":
    case "bigInt":
      return { type: `${col.unsigned ? "u" : ""}int${col.type === "bigInt" ? 64 : 32}`, imports: [] };
    case "year":
      return { type: "int64", imports: [] };
    case "float":
    case "double":
      return { type: "float64", imports: [] };
    case "decimal":
      return { type: "numeric.Decimal", imports: ["go.laravel.com/numeric"] };
    case "boolean":
      return { type: "bool", imports: [] };
    case "date":
      return { type: "date.Date", imports: ["go.laravel.com/date"] };
    case "dateTime":
    case "dateTimeTz":
    case "timestamp":
      return { type: "time.Time", imports: ["time"] };
    case "json":
      return { type: "db.JSON[map[string]any]", imports: ["go.laravel.com/db"] };
    case "uuid":
      return { type: "uuid.UUID", imports: ["uuid"] };
    case "binary":
      return { type: "[]byte", imports: [] };
    default:
      return { type: "string", imports: [] };
  }
}

function modelFile(ctx: CodegenContext, table: CgTable, models: Map<string, string>): string {
  const name = models.get(table.id) ?? "Model";
  const imports = new Set<string>();
  const fields = goFieldNames(table);
  const rows: Array<[string, string, string]> = [];
  for (const col of table.columns) {
    const t = goType(col);
    t.imports.forEach((i) => imports.add(i));
    const type = col.nullable && !t.type.startsWith("[]") ? `*${t.type}` : t.type;
    const field = fields.get(col.name) ?? goExportedName(col.name);
    // Laravel Go maps a field to the snake_case of its name; rename only when that differs.
    const rename = toSnakeCase(field) !== col.name ? col.name : "";
    const hasDefault = !!col.default && col.default.kind !== "null";
    const dbTag = rename || hasDefault ? ` db:"${rename}${hasDefault ? ",default" : ""}"` : "";
    rows.push([field, type, `\`json:"${col.name}"${dbTag}\``]);
  }

  const relRows: Array<[string, string, string]> = [];
  const notes: string[] = [];
  for (const rel of tableRelations(ctx.schema, table)) {
    const other = models.get(rel.other.id);
    if (!other) continue;
    if (rel.fk.columns.length > 1) {
      notes.push(`// ${goExportedName(rel.name)}: composite foreign key (${rel.fk.columns.join(", ")}) is not supported by model relationships.`);
      continue;
    }
    const kind = rel.kind === "belongsTo" ? "belongs_to" : rel.kind === "hasOne" ? "has_one" : "has_many";
    const keys: string[] = [];
    const fkCol = first(rel.fk.columns);
    const refCol = first(rel.fk.refColumns);
    if (rel.kind === "belongsTo") {
      if (fkCol !== `${rel.name}_id`) keys.push(`foreign_key=${fkCol}`);
      if (refCol !== "id") keys.push(`owner_key=${refCol}`);
    } else {
      if (fkCol !== `${toSnakeCase(name)}_id`) keys.push(`foreign_key=${fkCol}`);
      if (refCol !== "id") keys.push(`local_key=${refCol}`);
    }
    const type = rel.kind === "hasMany" ? `[]${other}` : `*${other}`;
    relRows.push([goExportedName(rel.name), type, `\`json:"${rel.name},omitzero" model:"${[kind, ...keys].join(",")}"\``]);
  }

  const body = [...alignFields(rows), ...(relRows.length > 0 || notes.length > 0 ? ["", ...notes.map((n) => `\t${n}`), ...alignFields(relRows)] : [])];
  const conventional = pluralize(toSnakeCase(name)) === table.name;
  const tableName = conventional
    ? ""
    : `\n// TableName returns the table name for ${name}.\nfunc (${name}) TableName() string {\n\treturn ${dq(table.name)}\n}\n`;
  const comment = table.comment ? `// ${name} ${table.comment.replace(/\n/g, " ")}` : `// ${name} maps the ${table.name} table.`;
  return `package models

${goImports(imports)}${comment}
type ${name} struct {
${body.join("\n")}
}
${tableName}`;
}

export const laravelGoTarget: CodegenTarget = {
  id: "laravel-go",
  title: "Laravel Go",
  language: "go",
  badge: "Beta",
  summary: "Official Laravel for Go: forward-only migrations and struct models.",
  docsUrl: "https://github.com/laravel/go-framework/blob/0.x/docs/migrations.md",
  supportedDbTypes: ["mysql", "postgres", "sqlite"],
  produces: { models: true, migrations: true },
  options: [
    tableNamingOption("preserve"),
    { key: "conventions", label: "Add ID() and Timestamps() to tables without a primary key", type: "boolean", default: false },
  ],
  generate(ctx) {
    const files: GeneratedFile[] = [];
    if (ctx.options.migrations) files.push(...migrations(ctx));
    if (ctx.options.models) {
      const models = modelClassNames(ctx.schema.tables, GO_RESERVED, true);
      for (const table of ctx.schema.tables) {
        files.push({ path: `models/${goFileName(models.get(table.id) ?? "model")}.go`, content: modelFile(ctx, table, models) });
      }
    }
    files.push(
      readmeFile(laravelGoTarget, ctx, {
        steps: [
          "Copy `database/migrations/*.go` into your app's `database/migrations` directory.",
          "Register them: in `database/migrations/migrations.go`, change `var All = []db.Migration{...}` to `var All = append([]db.Migration{...}, Blueprint...)`.",
          "Copy `models/*.go` into `models`.",
          "Run `laravel migrate` (or `go run . migrate`).",
        ],
        notes: [
          "Written for Laravel Go v0.2 (go.laravel.com), which is in beta: APIs may change before 1.0.",
          "Laravel Go migrations are forward-only, so no down migrations are generated.",
          "Laravel Go supports PostgreSQL, MySQL, MariaDB and SQLite.",
        ],
      })
    );
    return files;
  },
};
