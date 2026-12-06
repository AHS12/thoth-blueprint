import { laravelPhpPrinter } from "../laravel-family/printers";
import { planMigrations } from "../laravel-family/plan";
import { modelClassNames, PHP_RESERVED_CLASS, toCamelCase, toModelName } from "../core/naming";
import { readmeFile } from "../core/readme";
import { tableRelations } from "../core/relations";
import { autoIncrementPk, first, getColumn, isIntegerType } from "../core/schema";
import { optionBool, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { indent, sq } from "../core/text";
import { type CgColumn, type CgTable, type GeneratedFile } from "../core/types";
import { laravelForeignName } from "../laravel-family/blueprint";

const I = "    ";

function migrationFile(name: string, usesRaw: boolean, up: string, down: string): GeneratedFile {
  const uses = [
    "use Illuminate\\Database\\Migrations\\Migration;",
    "use Illuminate\\Database\\Schema\\Blueprint;",
    usesRaw ? "use Illuminate\\Support\\Facades\\DB;" : "",
    "use Illuminate\\Support\\Facades\\Schema;",
  ].filter(Boolean);
  return {
    path: `database/migrations/${name}.php`,
    content: `<?php

${uses.join("\n")}

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
${indent(up, I + I)}
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
${indent(down, I + I)}
    }
};
`,
  };
}

function migrations(ctx: CodegenContext, addConventions: boolean): GeneratedFile[] {
  return planMigrations(ctx, laravelPhpPrinter, addConventions).map((plan) => {
    if (plan.kind === "create") {
      const up = `Schema::create(${sq(plan.table.name)}, function (Blueprint $table) {\n${indent(plan.lines.join("\n"), I)}\n});`;
      return migrationFile(plan.name, plan.state.usesRaw, up, `Schema::dropIfExists(${sq(plan.table.name)});`);
    }
    const up = plan.perTable
      .map((g) => `Schema::table(${sq(g.table)}, function (Blueprint $table) {\n${indent(g.lines.join("\n"), I)}\n});`)
      .join("\n\n");
    const down = plan.perTable
      .map(
        (g) =>
          `Schema::table(${sq(g.table)}, function (Blueprint $table) {\n${g.fks
            .map((fk) => `${I}$table->dropForeign(${sq(laravelForeignName(fk))});`)
            .join("\n")}\n});`
      )
      .join("\n\n");
    return migrationFile(plan.name, plan.state.usesRaw, up, down);
  });
}

// --- Eloquent models --------------------------------------------------------

function castFor(col: CgColumn): string | null {
  switch (col.type) {
    case "boolean":
      return "boolean";
    case "tinyInt":
    case "smallInt":
    case "int":
    case "bigInt":
      return "integer";
    case "decimal":
      return `decimal:${col.scale ?? 2}`;
    case "float":
    case "double":
      return "float";
    case "json":
      return "array";
    case "date":
      return "date";
    case "dateTime":
    case "dateTimeTz":
    case "timestamp":
      return "datetime";
    default:
      return null;
  }
}

const TIMESTAMP_COLUMNS = new Set(["created_at", "updated_at", "deleted_at"]);

function model(ctx: CodegenContext, table: CgTable, className: string, classNames: Map<string, string>): GeneratedFile {
  const imports = new Set<string>(["Illuminate\\Database\\Eloquent\\Model"]);
  const traits: string[] = [];
  const body: string[] = [];

  if (getColumn(table, "deleted_at")) {
    imports.add("Illuminate\\Database\\Eloquent\\SoftDeletes");
    traits.push("SoftDeletes");
  }

  body.push(`protected $table = ${sq(table.name)};`);
  const pk = table.primaryKey;
  if (pk.length > 1) {
    body.push(`// Composite primary key (${pk.join(", ")}): Eloquent supports single-column keys only.`);
    body.push(`protected $primaryKey = null;`, `public $incrementing = false;`);
  } else if (pk.length === 1) {
    const pkCol = getColumn(table, first(pk))!;
    if (first(pk) !== "id") body.push(`protected $primaryKey = ${sq(first(pk))};`);
    if (!autoIncrementPk(table)) body.push(`public $incrementing = false;`);
    if (!isIntegerType(pkCol.type)) body.push(`protected $keyType = 'string';`);
  }
  if (!getColumn(table, "created_at") || !getColumn(table, "updated_at")) {
    body.push(`public $timestamps = false;`);
  }

  const fillable = table.columns.filter(
    (c) => !(c.pk && c.autoIncrement) && !c.generated && !TIMESTAMP_COLUMNS.has(c.name)
  );
  if (fillable.length > 0) {
    body.push(
      "",
      "/**",
      " * The attributes that are mass assignable.",
      " *",
      " * @var list<string>",
      " */",
      `protected $fillable = [\n${fillable.map((c) => `${I}${sq(c.name)},`).join("\n")}\n];`
    );
  }

  const casts = table.columns
    .filter((c) => !TIMESTAMP_COLUMNS.has(c.name))
    .map((c) => [c.name, castFor(c)] as const)
    .filter((entry): entry is readonly [string, string] => !!entry[1]);
  if (casts.length > 0) {
    body.push(
      "",
      "/**",
      " * Get the attributes that should be cast.",
      " *",
      " * @return array<string, string>",
      " */",
      `protected function casts(): array\n{\n${I}return [\n${casts
        .map(([n, c]) => `${I}${I}${sq(n)} => ${sq(c)},`)
        .join("\n")}\n${I}];\n}`
    );
  }

  for (const rel of tableRelations(ctx.schema, table)) {
    const otherClass = classNames.get(rel.other.id) ?? toModelName(rel.other.name);
    const method = toCamelCase(rel.name);
    if (rel.fk.columns.length > 1) {
      body.push("", `// ${method}: composite foreign key (${rel.fk.columns.join(", ")}) is not supported by Eloquent relations.`);
      continue;
    }
    const type = rel.kind === "belongsTo" ? "BelongsTo" : rel.kind === "hasOne" ? "HasOne" : "HasMany";
    imports.add(`Illuminate\\Database\\Eloquent\\Relations\\${type}`);
    const call =
      rel.kind === "belongsTo"
        ? `$this->belongsTo(${otherClass}::class, ${sq(first(rel.fk.columns))}, ${sq(first(rel.fk.refColumns))})`
        : `$this->${rel.kind}(${otherClass}::class, ${sq(first(rel.fk.columns))}, ${sq(first(rel.fk.refColumns))})`;
    body.push("", `public function ${method}(): ${type}\n{\n${I}return ${call};\n}`);
  }

  const content = `<?php

namespace App\\Models;

${[...imports].sort().map((i) => `use ${i};`).join("\n")}

class ${className} extends Model
{
${traits.length > 0 ? `${I}use ${traits.join(", ")};\n\n` : ""}${indent(body.join("\n"), I)}
}
`;
  return { path: `app/Models/${className}.php`, content };
}

export const laravelTarget: CodegenTarget = {
  id: "laravel",
  title: "Laravel",
  language: "php",
  summary: "Schema builder migrations and Eloquent models.",
  docsUrl: "https://laravel.com/docs/migrations",
  supportedDbTypes: ["mysql", "postgres", "sqlite", "mssql"],
  produces: { models: true, migrations: true },
  options: [
    tableNamingOption("snake"),
    {
      key: "conventions",
      label: "Add id() and timestamps() to tables without a primary key",
      type: "boolean",
      default: true,
    },
  ],
  generate(ctx) {
    const files: GeneratedFile[] = [];
    if (ctx.options.migrations) files.push(...migrations(ctx, optionBool(ctx, "conventions", true)));
    if (ctx.options.models) {
      const names = modelClassNames(ctx.schema.tables, PHP_RESERVED_CLASS);
      for (const table of ctx.schema.tables) files.push(model(ctx, table, names.get(table.id)!, names));
    }
    files.push(
      readmeFile(laravelTarget, ctx, {
        steps: [
          "Copy `database/migrations/*` into your Laravel project's `database/migrations` directory.",
          "Copy `app/Models/*` into `app/Models`.",
          "Run `php artisan migrate`.",
        ],
        notes: ["Migrations are ordered so referenced tables are created first."],
      })
    );
    return files;
  },
};
