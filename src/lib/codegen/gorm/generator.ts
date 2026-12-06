import { GO_RESERVED, modelClassNames } from "../core/naming";
import { readmeFile } from "../core/readme";
import { schemaSql } from "../core/sql";
import { tableNamingOption, type CodegenTarget } from "../core/target";
import { type GeneratedFile } from "../core/types";
import { goFileName } from "../go/common";
import { gormModelFile } from "../go/gorm-structs";

const sqlFile = (statements: string[]) =>
  statements.length === 0 ? "" : statements.map((s) => `${s};`).join("\n\n") + "\n";

export const gormTarget: CodegenTarget = {
  id: "gorm",
  title: "GORM",
  language: "go",
  summary: "GORM model structs with AutoMigrate, plus golang-migrate SQL files.",
  docsUrl: "https://gorm.io/docs/models.html",
  supportedDbTypes: ["mysql", "postgres", "sqlite", "mssql"],
  produces: { models: true, migrations: true },
  options: [tableNamingOption("preserve")],
  generate(ctx) {
    const files: GeneratedFile[] = [];
    const models = modelClassNames(ctx.schema.tables, GO_RESERVED, true);
    if (ctx.options.models) {
      for (const table of ctx.schema.tables) {
        const name = models.get(table.id) ?? "Model";
        files.push({
          path: `models/${goFileName(name)}.go`,
          content: gormModelFile(ctx.schema, table, { flavor: "gorm", packageName: "models", models }),
        });
      }
      files.push({
        path: "models/migrate.go",
        content: `package models

import "gorm.io/gorm"

// AutoMigrate creates or updates every table, referenced tables first.
func AutoMigrate(db *gorm.DB) error {
\treturn db.AutoMigrate(
${ctx.schema.tables.map((t) => `\t\t&${models.get(t.id)}{},`).join("\n")}
\t)
}
`,
      });
    }
    if (ctx.options.migrations) {
      const sql = schemaSql(ctx.diagram, ctx.schema, ctx.options.foreignKeys);
      files.push(
        { path: "migrations/000001_create_schema.up.sql", content: sqlFile(sql.up) },
        { path: "migrations/000001_create_schema.down.sql", content: sqlFile(sql.down) }
      );
    }
    files.push(
      readmeFile(gormTarget, ctx, {
        steps: [
          "Copy `models/*.go` into a `models` package in your Go module.",
          "Either call `models.AutoMigrate(db)` at startup, or run the SQL in `migrations/` with golang-migrate: `migrate -path migrations -database \"$DATABASE_URL\" up`.",
          "Run `go mod tidy` to add the libraries the models import.",
        ],
        notes: [
          "Use one approach for schema changes: AutoMigrate or the SQL migrations, not both.",
          "Models use github.com/shopspring/decimal, github.com/google/uuid and gorm.io/datatypes where those column types appear.",
        ],
      })
    );
    return files;
  },
};
