import { GO_RESERVED, modelClassNames, toPascalCase } from "../core/naming";
import { readmeFile } from "../core/readme";
import { optionBool, optionString, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { compactTimestamp, dq, indent } from "../core/text";
import { type GeneratedFile } from "../core/types";
import { goFileName } from "../go/common";
import { gormModelFile } from "../go/gorm-structs";
import { laravelForeignName } from "../laravel-family/blueprint";
import { goravelPrinter } from "../laravel-family/printers";
import { planMigrations } from "../laravel-family/plan";

function structName(migrationName: string): string {
  const [stamp, ...rest] = migrationName.split("_");
  return `M${stamp}${toPascalCase(rest.join("_"))}`;
}

function migrationFile(module: string, name: string, up: string, down: string): GeneratedFile {
  const struct = structName(name);
  return {
    path: `database/migrations/${name}.go`,
    content: `package migrations

import (
\t"github.com/goravel/framework/contracts/database/schema"

\t"${module}/app/facades"
)

type ${struct} struct {
}

// Signature The unique signature for the migration.
func (r *${struct}) Signature() string {
\treturn "${name}"
}

// Up Run the migrations.
func (r *${struct}) Up() error {
${indent(up, "\t")}
}

// Down Reverse the migrations.
func (r *${struct}) Down() error {
${indent(down, "\t")}
}
`,
  };
}

/** Runs several schema calls, returning the first error. */
function sequence(calls: string[]): string {
  if (calls.length === 1) return `return ${calls[0]}`;
  return [
    ...calls.slice(0, -1).map((c) => `if err := ${c}; err != nil {\n\treturn err\n}`),
    `return ${calls[calls.length - 1]}`,
  ].join("\n");
}

function migrations(ctx: CodegenContext, module: string): { files: GeneratedFile[]; structs: string[] } {
  const plans = planMigrations(ctx, goravelPrinter, optionBool(ctx, "conventions", false), compactTimestamp);
  const files = plans.map((plan) => {
    if (plan.kind === "create") {
      const up = `return facades.Schema().Create(${dq(plan.table.name)}, func(table schema.Blueprint) {\n${indent(plan.lines.join("\n"), "\t")}\n})`;
      return migrationFile(module, plan.name, up, `return facades.Schema().DropIfExists(${dq(plan.table.name)})`);
    }
    const up = sequence(
      plan.perTable.map(
        (g) => `facades.Schema().Table(${dq(g.table)}, func(table schema.Blueprint) {\n${indent(g.lines.join("\n"), "\t")}\n})`
      )
    );
    const down = sequence(
      plan.perTable.map(
        (g) =>
          `facades.Schema().Table(${dq(g.table)}, func(table schema.Blueprint) {\n${g.fks
            .map((fk) => `\ttable.DropForeignByName(${dq(laravelForeignName(fk))})`)
            .join("\n")}\n})`
      )
    );
    return migrationFile(module, plan.name, up, down);
  });
  return { files, structs: plans.map((p) => structName(p.name)) };
}

export const goravelTarget: CodegenTarget = {
  id: "goravel",
  title: "Goravel",
  language: "go",
  summary: "Laravel-style Go framework: schema migrations and ORM models.",
  docsUrl: "https://www.goravel.dev/database/migrations.html",
  supportedDbTypes: ["mysql", "postgres", "sqlite", "mssql"],
  produces: { models: true, migrations: true },
  options: [
    tableNamingOption("preserve"),
    { key: "module", label: "Go module name", description: "Used in import paths, e.g. goravel/app/facades.", type: "text", default: "goravel" },
    { key: "conventions", label: "Add ID() and Timestamps() to tables without a primary key", type: "boolean", default: false },
  ],
  generate(ctx) {
    const module = optionString(ctx, "module", "goravel").trim() || "goravel";
    const files: GeneratedFile[] = [];
    if (ctx.options.migrations) {
      const { files: migrationFiles, structs } = migrations(ctx, module);
      files.push(...migrationFiles);
      files.push({
        path: "bootstrap/migrations.go",
        content: `package bootstrap

import (
\t"github.com/goravel/framework/contracts/database/schema"

\t"${module}/database/migrations"
)

func Migrations() []schema.Migration {
\treturn []schema.Migration{
${structs.map((s) => `\t\t&migrations.${s}{},`).join("\n")}
\t}
}
`,
      });
    }
    if (ctx.options.models) {
      const models = modelClassNames(ctx.schema.tables, GO_RESERVED, true);
      for (const table of ctx.schema.tables) {
        const name = models.get(table.id) ?? "Model";
        files.push({
          path: `app/models/${goFileName(name)}.go`,
          content: gormModelFile(ctx.schema, table, { flavor: "goravel", packageName: "models", models }),
        });
      }
    }
    files.push(
      readmeFile(goravelTarget, ctx, {
        steps: [
          "Copy `database/migrations/*.go` into your Goravel project's `database/migrations` directory.",
          "Merge the entries in `bootstrap/migrations.go` into your project's `Migrations()` list (keep the framework's own migrations).",
          "Copy `app/models/*.go` into `app/models`.",
          "Run `go run . artisan migrate`.",
        ],
        notes: [
          `Written for github.com/goravel/framework v1.18. Imports assume the Go module is named "${module}".`,
          "Goravel has no binary or year column method: binary columns use table.Column(name, type) and year columns use Integer().",
          "Lines marked TODO use schema features Goravel's builder does not have (raw defaults, generated columns, SET NULL on update).",
          "Models use github.com/shopspring/decimal, github.com/google/uuid and gorm.io/datatypes where those column types appear.",
        ],
      })
    );
    return files;
  },
};
