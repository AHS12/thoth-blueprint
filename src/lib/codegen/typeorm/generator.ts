import { modelClassNames, safeIdentifier, toCamelCase, toPascalCase, TS_RESERVED } from "../core/naming";
import { readmeFile } from "../core/readme";
import { tableRelations } from "../core/relations";
import { autoIncrementPk, first, tableById } from "../core/schema";
import { planSqlMigrations } from "../core/sql-plan";
import { tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { templateLiteral } from "../core/text";
import { type CgColumn, type CgTable, type GeneratedFile, type RefAction } from "../core/types";
import { addImport, objectLiteral, tsDefaultLiteral, tsImportLines, tsPropNames, tsType } from "../ts/common";

// --- Migrations -------------------------------------------------------------

function migrations(ctx: CodegenContext): GeneratedFile[] {
  return planSqlMigrations(ctx).map((m) => {
    const base = m.table ? `Create${toPascalCase(m.table.name) || "Table"}Table` : "AddForeignKeys";
    const stamp = m.at.getTime();
    const className = `${base}${stamp}`;
    const q = (sql: string) => `        await queryRunner.query(${templateLiteral(sql)});`;
    return {
      path: `src/migrations/${stamp}-${base}.ts`,
      content: `import { MigrationInterface, QueryRunner } from "typeorm";

export class ${className} implements MigrationInterface {
    name = "${className}";

    public async up(queryRunner: QueryRunner): Promise<void> {
${m.up.map(q).join("\n")}
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
${m.down.map(q).join("\n")}
    }
}
`,
    };
  });
}

// --- Entities ---------------------------------------------------------------

const ACTION: Record<RefAction, string> = {
  CASCADE: "CASCADE",
  "SET NULL": "SET NULL",
  RESTRICT: "RESTRICT",
  "NO ACTION": "NO ACTION",
  "SET DEFAULT": "SET DEFAULT",
};

function columnOptions(ctx: CodegenContext, col: CgColumn): string {
  const nativeEnum = ctx.schema.dbType === "mysql" || ctx.schema.dbType === "postgres";
  let type = col.rawType.toLowerCase();
  if (col.type === "enum") type = nativeEnum ? "enum" : "simple-enum";
  const def = tsDefaultLiteral(col);
  const expr = col.default?.kind === "expression" ? col.default.value : undefined;
  return objectLiteral([
    ["name", JSON.stringify(col.name)],
    ["type", JSON.stringify(type)],
    ["length", col.length && (col.type === "string" || col.type === "char") ? String(col.length) : undefined],
    ["precision", col.type === "decimal" && col.precision ? String(col.precision) : undefined],
    ["scale", col.type === "decimal" && col.precision ? String(col.scale ?? 0) : undefined],
    ["enum", col.type === "enum" ? `[${col.enumValues.map((v) => JSON.stringify(v)).join(", ")}]` : undefined],
    ["unsigned", col.unsigned && ctx.schema.dbType === "mysql" ? "true" : undefined],
    ["nullable", col.nullable ? "true" : undefined],
    ["unique", col.unique ? "true" : undefined],
    ["default", def ?? (expr ? `() => ${JSON.stringify(expr)}` : undefined)],
    ["comment", col.comment ? JSON.stringify(col.comment) : undefined],
  ]);
}

function entityFile(ctx: CodegenContext, table: CgTable, classes: Map<string, string>): string {
  const className = classes.get(table.id) ?? "Entity";
  const imports = new Map<string, Set<string>>();
  const typeorm = (name: string) => addImport(imports, "typeorm", name);
  typeorm("Entity");
  const props = tsPropNames(table);
  const lines: string[] = [];
  const classDecorators: string[] = [
    `@Entity(${objectLiteral([["name", JSON.stringify(table.name)], ["comment", table.comment ? JSON.stringify(table.comment) : undefined]])})`,
  ];
  for (const index of table.indexes) {
    typeorm("Index");
    const cols = index.columns.map((c) => JSON.stringify(props.get(c) ?? c)).join(", ");
    classDecorators.push(`@Index(${JSON.stringify(index.name)}, [${cols}]${index.unique ? ", { unique: true }" : ""})`);
  }

  const autoPk = autoIncrementPk(table);
  for (const col of table.columns) {
    const prop = props.get(col.name) ?? col.name;
    const type = tsType(col, { bigintAsString: true });
    if (col === autoPk) {
      typeorm("PrimaryGeneratedColumn");
      lines.push(`@PrimaryGeneratedColumn("increment", ${objectLiteral([["name", JSON.stringify(col.name)], ["type", JSON.stringify(col.rawType.toLowerCase())]])})`);
    } else if (col.pk) {
      typeorm("PrimaryColumn");
      lines.push(`@PrimaryColumn(${columnOptions(ctx, col)})`);
    } else {
      typeorm("Column");
      lines.push(`@Column(${columnOptions(ctx, col)})`);
    }
    lines.push(`${prop}!: ${type}${col.nullable ? " | null" : ""};`, "");
  }

  const relationImports = new Set<string>();
  for (const rel of tableRelations(ctx.schema, table)) {
    const other = classes.get(rel.other.id);
    if (!other) continue;
    if (other !== className) relationImports.add(other);
    typeorm("Relation");
    const prop = safeIdentifier(toCamelCase(rel.name), TS_RESERVED);
    const inverse = tableRelations(ctx.schema, rel.other).find(
      (r) => r.fk === rel.fk && r.kind !== rel.kind
    );
    const inverseArg = inverse ? `, (${toCamelCase(other)}) => ${toCamelCase(other)}.${toCamelCase(inverse.name)}` : "";
    if (rel.kind === "belongsTo") {
      const decorator = rel.fk.oneToOne ? "OneToOne" : "ManyToOne";
      typeorm(decorator);
      typeorm("JoinColumn");
      const opts = objectLiteral([
        ["onDelete", rel.fk.onDelete ? JSON.stringify(ACTION[rel.fk.onDelete]) : undefined],
        ["onUpdate", rel.fk.onUpdate ? JSON.stringify(ACTION[rel.fk.onUpdate]) : undefined],
        ["nullable", rel.nullable ? "true" : undefined],
      ]);
      lines.push(`@${decorator}(() => ${other}${inverseArg}${opts ? `, ${opts}` : ""})`);
      const join =
        rel.fk.columns.length === 1
          ? `@JoinColumn({ name: ${JSON.stringify(first(rel.fk.columns))}, referencedColumnName: ${JSON.stringify(
              classPropName(ctx, rel.fk.refTableId, first(rel.fk.refColumns))
            )} })`
          : `@JoinColumn([${rel.fk.columns
              .map(
                (c, i) =>
                  `{ name: ${JSON.stringify(c)}, referencedColumnName: ${JSON.stringify(
                    classPropName(ctx, rel.fk.refTableId, rel.fk.refColumns[i] ?? "")
                  )} }`
              )
              .join(", ")}])`;
      lines.push(join, `${prop}!: Relation<${other}>${rel.nullable ? " | null" : ""};`, "");
    } else if (rel.kind === "hasOne") {
      typeorm("OneToOne");
      lines.push(`@OneToOne(() => ${other}${inverseArg})`, `${prop}!: Relation<${other}> | null;`, "");
    } else {
      typeorm("OneToMany");
      lines.push(`@OneToMany(() => ${other}${inverseArg})`, `${prop}!: Relation<${other}>[];`, "");
    }
  }
  while (lines[lines.length - 1] === "") lines.pop();

  for (const other of relationImports) addImport(imports, `./${other}`, other);
  return `${tsImportLines(imports)}

${classDecorators.join("\n")}
export class ${className} {
${lines.map((l) => (l ? `    ${l}` : "")).join("\n")}
}
`;
}

/** Property name of a column in another table's entity. */
function classPropName(ctx: CodegenContext, tableId: string, column: string): string {
  const table = tableById(ctx.schema, tableId);
  return (table && tsPropNames(table).get(column)) ?? column;
}

export const typeormTarget: CodegenTarget = {
  id: "typeorm",
  title: "TypeORM",
  language: "typescript",
  summary: "Entities with decorators and SQL migration classes.",
  docsUrl: "https://typeorm.io/docs/migrations/creating",
  supportedDbTypes: ["mysql", "postgres", "sqlite", "mssql"],
  produces: { models: true, migrations: true },
  options: [tableNamingOption("snake")],
  generate(ctx) {
    const files: GeneratedFile[] = [];
    if (ctx.options.migrations) files.push(...migrations(ctx));
    if (ctx.options.models) {
      const classes = modelClassNames(ctx.schema.tables, TS_RESERVED, true);
      for (const table of ctx.schema.tables) {
        const name = classes.get(table.id) ?? "Entity";
        files.push({ path: `src/entities/${name}.ts`, content: entityFile(ctx, table, classes) });
      }
    }
    files.push(
      readmeFile(typeormTarget, ctx, {
        steps: [
          "Copy `src/entities/*` and `src/migrations/*` into your project and list them in your DataSource (`entities` and `migrations`).",
          "Run `npx typeorm migration:run -d path/to/data-source.ts`.",
        ],
        notes: [
          "Entities use decorators: enable `experimentalDecorators` and `emitDecoratorMetadata` in tsconfig.json.",
          "bigint and decimal columns are typed as string, which is how TypeORM returns them.",
        ],
      })
    );
    return files;
  },
};
