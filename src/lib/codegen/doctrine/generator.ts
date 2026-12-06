import { modelClassNames, PHP_RESERVED_CLASS, safeIdentifier, toCamelCase, toPascalCase, uniqueName } from "../core/naming";
import { readmeFile } from "../core/readme";
import { tableRelations } from "../core/relations";
import { autoIncrementPk, getColumn } from "../core/schema";
import { flattenSqlMigrations, planSqlMigrations } from "../core/sql-plan";
import { optionString, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { compactTimestamp, indent, sq } from "../core/text";
import { type CgColumn, type CgTable, type GeneratedFile } from "../core/types";

const I = "    ";

// --- Migration --------------------------------------------------------------

function migrationFile(ctx: CodegenContext): GeneratedFile {
  const { up, down } = flattenSqlMigrations(planSqlMigrations(ctx));
  const version = `Version${compactTimestamp(ctx.now)}`;
  const add = (sql: string) => `$this->addSql(${sq(sql)});`;
  return {
    path: `migrations/${version}.php`,
    content: `<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\\DBAL\\Schema\\Schema;
use Doctrine\\Migrations\\AbstractMigration;

final class ${version} extends AbstractMigration
{
    public function getDescription(): string
    {
        return ${sq(`Create the ${ctx.schema.name} schema (${ctx.schema.tables.length} tables)`)};
    }

    public function up(Schema $schema): void
    {
${indent(up.map(add).join("\n"), I + I)}
    }

    public function down(Schema $schema): void
    {
${indent(down.map(add).join("\n"), I + I)}
    }
}
`,
  };
}

// --- Entities ---------------------------------------------------------------

interface PhpType {
  dbal: string;
  php: string;
}

function phpType(col: CgColumn): PhpType {
  switch (col.type) {
    case "string":
    case "char":
    case "enum":
    case "set":
      return { dbal: "Types::STRING", php: "string" };
    case "text":
    case "mediumText":
    case "longText":
      return { dbal: "Types::TEXT", php: "string" };
    case "tinyInt":
    case "smallInt":
    case "year":
      return { dbal: "Types::SMALLINT", php: "int" };
    case "int":
      return { dbal: "Types::INTEGER", php: "int" };
    case "bigInt":
      return { dbal: "Types::BIGINT", php: "int" };
    case "decimal":
      return { dbal: "Types::DECIMAL", php: "string" };
    case "float":
    case "double":
      return { dbal: "Types::FLOAT", php: "float" };
    case "boolean":
      return { dbal: "Types::BOOLEAN", php: "bool" };
    case "date":
      return { dbal: "Types::DATE_IMMUTABLE", php: "\\DateTimeImmutable" };
    case "time":
      return { dbal: "Types::TIME_IMMUTABLE", php: "\\DateTimeImmutable" };
    case "dateTime":
    case "timestamp":
      return { dbal: "Types::DATETIME_IMMUTABLE", php: "\\DateTimeImmutable" };
    case "dateTimeTz":
      return { dbal: "Types::DATETIMETZ_IMMUTABLE", php: "\\DateTimeImmutable" };
    case "json":
      return { dbal: "Types::JSON", php: "array" };
    case "uuid":
      return { dbal: "Types::GUID", php: "string" };
    case "binary":
      return { dbal: "Types::BLOB", php: "mixed" };
  }
}

function phpLiteral(col: CgColumn): string | null {
  const d = col.default;
  if (!d) return null;
  switch (d.kind) {
    case "string":
      return sq(d.value);
    case "number":
      return String(d.value);
    case "boolean":
      return d.value ? "true" : "false";
    case "expression":
      return /^CURRENT_TIMESTAMP(\(\))?$/i.test(d.value) ? sq("CURRENT_TIMESTAMP") : null;
    default:
      return null;
  }
}

function columnAttribute(col: CgColumn): string {
  const t = phpType(col);
  const args = [`name: ${sq(col.name)}`, `type: ${t.dbal}`];
  if ((col.type === "string" || col.type === "char") && col.length) args.push(`length: ${col.length}`);
  if (col.type === "decimal" && col.precision) args.push(`precision: ${col.precision}`, `scale: ${col.scale ?? 0}`);
  if (col.nullable) args.push("nullable: true");
  if (col.unique) args.push("unique: true");
  const options: string[] = [];
  if (col.unsigned) options.push(`'unsigned' => true`);
  if (col.type === "char") options.push(`'fixed' => true`);
  const def = phpLiteral(col);
  if (def !== null) options.push(`'default' => ${def}`);
  const comment = [col.comment, col.type === "enum" || col.type === "set" ? `Allowed: ${col.enumValues.join(", ")}` : ""]
    .filter(Boolean)
    .join(". ");
  if (comment) options.push(`'comment' => ${sq(comment)}`);
  if (options.length > 0) args.push(`options: [${options.join(", ")}]`);
  return `#[ORM\\Column(${args.join(", ")})]`;
}

function entityFile(ctx: CodegenContext, table: CgTable, classes: Map<string, string>, namespace: string): string {
  const className = classes.get(table.id) ?? "Entity";
  const used = new Set<string>();
  const relations = tableRelations(ctx.schema, table);
  const relProps = new Map(relations.map((r) => [r, uniqueName(safeIdentifier(toCamelCase(r.name), PHP_RESERVED_CLASS, false), used)]));
  const fkColumns = new Set(relations.filter((r) => r.kind === "belongsTo").flatMap((r) => r.fk.columns));
  const props = new Map<string, string>();
  for (const col of table.columns) {
    if (!fkColumns.has(col.name)) props.set(col.name, uniqueName(safeIdentifier(toCamelCase(col.name) || "column", PHP_RESERVED_CLASS, false), used));
  }
  const propOf = (column: string) => props.get(column) ?? column;

  const attrs = [`#[ORM\\Entity]`];
  const tableArgs = [`name: ${sq(table.name)}`];
  if (table.comment) tableArgs.push(`options: ['comment' => ${sq(table.comment)}]`);
  attrs.push(`#[ORM\\Table(${tableArgs.join(", ")})]`);
  for (const index of table.indexes) {
    attrs.push(`#[ORM\\${index.unique ? "UniqueConstraint" : "Index"}(name: ${sq(index.name)}, columns: [${index.columns.map(sq).join(", ")}])]`);
  }

  const fields: string[] = [];
  const accessors: string[] = [];
  const collections: string[] = [];
  const autoPk = autoIncrementPk(table);
  let usesCollections = false;

  for (const col of table.columns) {
    if (fkColumns.has(col.name)) continue;
    const prop = propOf(col.name);
    const t = phpType(col);
    const lines: string[] = [];
    if (col.pk) lines.push("#[ORM\\Id]");
    if (col === autoPk) lines.push("#[ORM\\GeneratedValue]");
    lines.push(columnAttribute(col));
    const nullable = t.php === "mixed" ? "mixed" : `?${t.php}`;
    lines.push(`private ${nullable} $${prop} = null;`);
    fields.push(lines.join("\n"));
    const pascal = toPascalCase(prop);
    accessors.push(`public function get${pascal}(): ${nullable}\n{\n${I}return $this->${prop};\n}`);
    if (col !== autoPk) {
      accessors.push(`public function set${pascal}(${nullable} $${prop}): static\n{\n${I}$this->${prop} = $${prop};\n\n${I}return $this;\n}`);
    }
  }

  for (const rel of relations) {
    const other = classes.get(rel.other.id);
    if (!other) continue;
    const prop = relProps.get(rel) ?? rel.name;
    const inverse = tableRelations(ctx.schema, rel.other).find((r) => r.fk === rel.fk && r.kind !== rel.kind);
    const inverseProp = inverse ? toCamelCase(inverse.name) : undefined;
    const pascal = toPascalCase(prop);
    const lines: string[] = [];
    if (rel.kind === "belongsTo") {
      const isId = rel.fk.columns.every((c) => getColumn(table, c)?.pk);
      if (isId) lines.push("#[ORM\\Id]");
      const kind = rel.fk.oneToOne ? "OneToOne" : "ManyToOne";
      lines.push(`#[ORM\\${kind}(targetEntity: ${other}::class${inverseProp ? `, inversedBy: ${sq(inverseProp)}` : ""})]`);
      rel.fk.columns.forEach((c, i) => {
        const args = [`name: ${sq(c)}`, `referencedColumnName: ${sq(rel.fk.refColumns[i] ?? "id")}`];
        if (!rel.nullable) args.push("nullable: false");
        if (rel.fk.onDelete) args.push(`onDelete: ${sq(rel.fk.onDelete)}`);
        lines.push(`#[ORM\\JoinColumn(${args.join(", ")})]`);
      });
      lines.push(`private ?${other} $${prop} = null;`);
      accessors.push(`public function get${pascal}(): ?${other}\n{\n${I}return $this->${prop};\n}`);
      accessors.push(`public function set${pascal}(?${other} $${prop}): static\n{\n${I}$this->${prop} = $${prop};\n\n${I}return $this;\n}`);
    } else if (rel.kind === "hasOne") {
      lines.push(`#[ORM\\OneToOne(targetEntity: ${other}::class${inverse ? `, mappedBy: ${sq(toCamelCase(inverse.name))}` : ""})]`);
      lines.push(`private ?${other} $${prop} = null;`);
      accessors.push(`public function get${pascal}(): ?${other}\n{\n${I}return $this->${prop};\n}`);
    } else {
      usesCollections = true;
      lines.push(`/** @var Collection<int, ${other}> */`);
      lines.push(`#[ORM\\OneToMany(targetEntity: ${other}::class${inverse ? `, mappedBy: ${sq(toCamelCase(inverse.name))}` : ""})]`);
      lines.push(`private Collection $${prop};`);
      collections.push(prop);
      accessors.push(`/**\n * @return Collection<int, ${other}>\n */\npublic function get${pascal}(): Collection\n{\n${I}return $this->${prop};\n}`);
    }
    fields.push(lines.join("\n"));
  }

  const constructor =
    collections.length > 0
      ? [`public function __construct()\n{\n${collections.map((c) => `${I}$this->${c} = new ArrayCollection();`).join("\n")}\n}`]
      : [];
  const uses = [
    ...(usesCollections ? ["Doctrine\\Common\\Collections\\ArrayCollection", "Doctrine\\Common\\Collections\\Collection"] : []),
    "Doctrine\\DBAL\\Types\\Types",
    "Doctrine\\ORM\\Mapping as ORM",
  ];
  const body = [...fields, ...constructor, ...accessors].join("\n\n");
  return `<?php

declare(strict_types=1);

namespace ${namespace};

${uses.map((u) => `use ${u};`).join("\n")}

${attrs.join("\n")}
class ${className}
{
${indent(body, I)}
}
`;
}

export const doctrineTarget: CodegenTarget = {
  id: "doctrine",
  title: "Doctrine ORM",
  language: "php",
  summary: "Attribute-mapped entities (ORM 3) and a Doctrine Migrations version.",
  docsUrl: "https://www.doctrine-project.org/projects/doctrine-orm/en/current/reference/attributes-reference.html",
  supportedDbTypes: ["mysql", "postgres", "sqlite", "mssql"],
  produces: { models: true, migrations: true },
  options: [
    tableNamingOption("preserve"),
    { key: "namespace", label: "Entity namespace", type: "text", default: "App\\Entity" },
  ],
  generate(ctx) {
    const namespace = optionString(ctx, "namespace", "App\\Entity").trim().replace(/^\\+|\\+$/g, "") || "App\\Entity";
    const files: GeneratedFile[] = [];
    if (ctx.options.migrations) files.push(migrationFile(ctx));
    if (ctx.options.models) {
      const classes = modelClassNames(ctx.schema.tables, PHP_RESERVED_CLASS);
      for (const table of ctx.schema.tables) {
        const name = classes.get(table.id) ?? "Entity";
        files.push({ path: `src/Entity/${name}.php`, content: entityFile(ctx, table, classes, namespace) });
      }
    }
    files.push(
      readmeFile(doctrineTarget, ctx, {
        steps: [
          "Copy `src/Entity/*` into your entity directory (Symfony: `src/Entity`).",
          "Copy `migrations/*` into your Doctrine Migrations directory (Symfony: `migrations`).",
          "Run `php bin/console doctrine:migrations:migrate` (or `vendor/bin/doctrine-migrations migrate`).",
          "Check the mapping with `php bin/console doctrine:schema:validate`.",
        ],
        notes: [
          "Written for Doctrine ORM 3 and DBAL 4 attributes.",
          "Foreign-key columns are mapped through their association (for example `$user` for user_id).",
          "Enum and set columns are mapped as strings; their allowed values are kept in the column comment.",
        ],
      })
    );
    return files;
  },
};
