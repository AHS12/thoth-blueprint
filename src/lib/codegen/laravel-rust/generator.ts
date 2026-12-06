import { modelClassNames, pluralize, RUST_RESERVED, safeIdentifier, toSnakeCase, uniqueName } from "../core/naming";
import { readmeFile } from "../core/readme";
import { tableRelations } from "../core/relations";
import { first } from "../core/schema";
import { optionBool, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { dq, indent } from "../core/text";
import { type CgColumn, type CgTable, type GeneratedFile } from "../core/types";
import { laravelRustPrinter } from "../laravel-family/printers";
import { laravelStamp, planMigrations } from "../laravel-family/plan";

const I = "    ";

// --- Migrations -------------------------------------------------------------

function migrationFile(name: string, usesRaw: boolean, body: string): GeneratedFile {
  return {
    path: `database/migrations/${name}.rs`,
    content: `${usesRaw ? "use laravel::db;\n" : ""}use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
${indent(body, I)}
}
`,
  };
}

function migrations(ctx: CodegenContext): GeneratedFile[] {
  const plans = planMigrations(ctx, laravelRustPrinter, optionBool(ctx, "conventions", false), (d) => laravelStamp(d, true));
  return plans.map((plan) => {
    if (plan.kind === "create") {
      return migrationFile(
        plan.name,
        plan.state.usesRaw,
        `tx.schema()\n${I}.create(${dq(plan.table.name)}, |table| {\n${indent(plan.lines.join("\n"), I + I)}\n${I}})\n${I}.await`
      );
    }
    const blocks = plan.perTable.map(
      (g, i) =>
        `tx.schema()\n${I}.alter(${dq(g.table)}, |table| {\n${indent(g.lines.join("\n"), I + I)}\n${I}})\n${I}.await${i < plan.perTable.length - 1 ? "?;" : ""}`
    );
    return migrationFile(plan.name, plan.state.usesRaw, blocks.join("\n\n"));
  });
}

// --- Models -----------------------------------------------------------------

function rustType(col: CgColumn): { type: string; uses: string[] } {
  switch (col.type) {
    case "tinyInt":
    case "smallInt":
    case "int":
      return { type: col.unsigned ? "u32" : "i32", uses: [] };
    case "bigInt":
      return { type: col.unsigned ? "u64" : "i64", uses: [] };
    case "year":
      return { type: "i32", uses: [] };
    case "float":
    case "double":
      return { type: "f64", uses: [] };
    case "decimal":
      return { type: "Decimal", uses: ["laravel::numeric::Decimal"] };
    case "boolean":
      return { type: "bool", uses: [] };
    case "date":
      return { type: "civil::Date", uses: ["laravel::time::civil"] };
    case "time":
      return { type: "civil::Time", uses: ["laravel::time::civil"] };
    case "dateTime":
      return { type: "civil::DateTime", uses: ["laravel::time::civil"] };
    case "dateTimeTz":
    case "timestamp":
      return { type: "Timestamp", uses: ["laravel::time::Timestamp"] };
    case "json":
      return { type: "serde_json::Value", uses: [] };
    case "uuid":
      return { type: "Uuid", uses: ["laravel::str::Uuid"] };
    case "binary":
      return { type: "Vec<u8>", uses: [] };
    default:
      return { type: "String", uses: [] };
  }
}

function modelFile(ctx: CodegenContext, table: CgTable, models: Map<string, string>): string {
  const name = models.get(table.id) ?? "Model";
  const uses = new Set<string>();
  const used = new Set<string>();
  const lines: string[] = [];
  const modelArgs: string[] = [];
  if (pluralize(toSnakeCase(name)) !== table.name) modelArgs.push(`table = ${dq(table.name)}`);

  for (const col of table.columns) {
    const field = uniqueName(safeIdentifier(toSnakeCase(col.name) || "column", RUST_RESERVED), used);
    const t = rustType(col);
    t.uses.forEach((u) => uses.add(u));
    const attrs: string[] = [];
    if (col.pk && table.primaryKey.length === 1 && col.name !== "id") attrs.push("#[key]");
    if (field !== col.name) attrs.push(`#[column(${dq(col.name)})]`);
    if (col.default && col.default.kind !== "null") attrs.push("#[default]");
    lines.push(...attrs, `pub ${field}: ${col.nullable ? `Option<${t.type}>` : t.type},`);
  }
  if (table.primaryKey.length > 1) {
    lines.unshift(`// Composite primary key (${table.primaryKey.join(", ")}): mark the key columns as your app requires.`);
  }

  const relations = tableRelations(ctx.schema, table);
  const relLines: string[] = [];
  for (const rel of relations) {
    const other = models.get(rel.other.id);
    if (!other) continue;
    const field = uniqueName(safeIdentifier(rel.name, RUST_RESERVED), used);
    if (rel.fk.columns.length > 1) {
      relLines.push(`// ${field}: composite foreign key (${rel.fk.columns.join(", ")}) is not supported by model relationships.`);
      continue;
    }
    const fkCol = first(rel.fk.columns);
    const refCol = first(rel.fk.refColumns);
    const keys: string[] = [];
    let attr: string;
    let type: string;
    if (rel.kind === "belongsTo") {
      if (fkCol !== `${rel.name}_id`) keys.push(`foreign_key = ${dq(fkCol)}`);
      if (refCol !== "id") keys.push(`owner_key = ${dq(refCol)}`);
      attr = "belongs_to";
      type = rel.nullable ? `BelongsTo<Option<${other}>>` : `BelongsTo<${other}>`;
      uses.add("laravel::model::BelongsTo");
    } else {
      if (fkCol !== `${toSnakeCase(name)}_id`) keys.push(`foreign_key = ${dq(fkCol)}`);
      if (refCol !== "id") keys.push(`local_key = ${dq(refCol)}`);
      attr = rel.kind === "hasOne" ? "has_one" : "has_many";
      type = rel.kind === "hasOne" ? `HasOne<Option<${other}>>` : `HasMany<${other}>`;
      uses.add(rel.kind === "hasOne" ? "laravel::model::HasOne" : "laravel::model::HasMany");
    }
    relLines.push(`#[${attr}${keys.length > 0 ? `(${keys.join(", ")})` : ""}]`, `pub ${field}: ${type},`);
  }

  const otherModels = [...new Set(relations.map((r) => models.get(r.other.id)).filter((m): m is string => !!m && m !== name))].sort();
  const modelUses = [...uses].filter((u) => u.startsWith("laravel::model::")).map((u) => u.replace("laravel::model::", ""));
  const otherUses = [...uses].filter((u) => !u.startsWith("laravel::model::")).sort();
  const header = [
    `use laravel::model::{${[...modelUses.sort(), "model"].join(", ")}};`,
    ...otherUses.map((u) => `use ${u};`),
    ...(otherModels.length === 1 ? ["", `use crate::models::${otherModels[0]};`] : []),
    ...(otherModels.length > 1 ? ["", `use crate::models::{${otherModels.join(", ")}};`] : []),
  ];
  const comment = table.comment ? `/// ${table.comment.replace(/\n/g, " ")}\n` : "";
  return `${header.join("\n")}

${comment}#[model${modelArgs.length > 0 ? `(${modelArgs.join(", ")})` : ""}]
pub struct ${name} {
${indent([...lines, ...(relLines.length > 0 ? ["", ...relLines] : [])].join("\n"), I)}
}
`;
}

export const laravelRustTarget: CodegenTarget = {
  id: "laravel-rust",
  title: "Laravel Rust",
  language: "rust",
  badge: "Beta",
  summary: "Official Laravel for Rust: forward-only migrations and #[model] structs.",
  docsUrl: "https://github.com/laravel/rust-framework/blob/0.x/docs/migrations.md",
  supportedDbTypes: ["mysql", "postgres", "sqlite"],
  produces: { models: true, migrations: true },
  options: [
    tableNamingOption("preserve"),
    { key: "conventions", label: "Add id() and timestamps() to tables without a primary key", type: "boolean", default: false },
  ],
  generate(ctx) {
    const files: GeneratedFile[] = [];
    if (ctx.options.migrations) files.push(...migrations(ctx));
    if (ctx.options.models) {
      const models = modelClassNames(ctx.schema.tables, RUST_RESERVED, true);
      const modules: string[] = [];
      for (const table of ctx.schema.tables) {
        const name = models.get(table.id) ?? "Model";
        const module = safeIdentifier(toSnakeCase(name), RUST_RESERVED);
        modules.push(`mod ${module};\npub use ${module}::${name};`);
        files.push({ path: `src/models/${module}.rs`, content: modelFile(ctx, table, models) });
      }
      files.push({ path: "src/models/mod.rs", content: modules.join("\n") + "\n" });
    }
    files.push(
      readmeFile(laravelRustTarget, ctx, {
        steps: [
          "Copy `database/migrations/*.rs` into your app's `database/migrations` directory. The `migrations!` macro picks them up at compile time.",
          "Copy `src/models/*.rs` into `src/models` and merge `src/models/mod.rs` with your existing module list.",
          "Run `laravel migrate` (or `cargo run -- migrate`).",
        ],
        notes: [
          "Written for the laravel-rust crate v0.2, which is in beta: APIs may change before 1.0.",
          "Laravel Rust migrations are forward-only, so no down migrations are generated.",
          "Laravel Rust supports PostgreSQL, MySQL, MariaDB and SQLite.",
        ],
      })
    );
    return files;
  },
};
