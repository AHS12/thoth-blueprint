import { modelClassNames, safeIdentifier, toCamelCase, TS_RESERVED, uniqueName } from "../core/naming";
import { readmeFile } from "../core/readme";
import { tableRelations } from "../core/relations";
import { autoIncrementPk, first, getColumn } from "../core/schema";
import { planSqlMigrations } from "../core/sql-plan";
import { tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { compactTimestamp, templateLiteral } from "../core/text";
import { type CgColumn, type CgTable, type GeneratedFile, type RefAction } from "../core/types";
import { addImport, objectLiteral, tsDefaultLiteral, tsImportLines, tsPropNames, tsType } from "../ts/common";

const CORE = "@mikro-orm/core";

// --- Migrations -------------------------------------------------------------

function migrations(ctx: CodegenContext): GeneratedFile[] {
  return planSqlMigrations(ctx).map((m) => {
    const className = `Migration${compactTimestamp(m.at)}`;
    const add = (sql: string) => `    this.addSql(${templateLiteral(sql)});`;
    return {
      path: `src/migrations/${className}.ts`,
      content: `import { Migration } from "@mikro-orm/migrations";

// ${m.table ? `Create the ${m.table.name} table.` : "Add foreign keys."}
export class ${className} extends Migration {
  override async up(): Promise<void> {
${m.up.map(add).join("\n")}
  }

  override async down(): Promise<void> {
${m.down.map(add).join("\n")}
  }
}
`,
    };
  });
}

// --- Entities ---------------------------------------------------------------

const RULE: Record<RefAction, string> = {
  CASCADE: "cascade",
  "SET NULL": "set null",
  RESTRICT: "restrict",
  "NO ACTION": "no action",
  "SET DEFAULT": "set default",
};

function propertyOptions(col: CgColumn, extra: Array<[string, string | undefined]> = []): string {
  const def = tsDefaultLiteral(col);
  const expr = col.default?.kind === "expression" ? col.default.value : undefined;
  return objectLiteral([
    ["fieldName", JSON.stringify(col.name)],
    ["columnType", JSON.stringify(columnType(col))],
    ...extra,
    ["nullable", col.nullable ? "true" : undefined],
    ["unique", col.unique ? "true" : undefined],
    ["unsigned", col.unsigned ? "true" : undefined],
    ["default", def ?? undefined],
    ["defaultRaw", expr ? JSON.stringify(expr) : undefined],
    ["comment", col.comment ? JSON.stringify(col.comment) : undefined],
  ]);
}

function columnType(col: CgColumn): string {
  const raw = col.rawType.toLowerCase();
  if ((col.type === "string" || col.type === "char") && col.length) return `${raw}(${col.length})`;
  if (col.type === "decimal" && col.precision) return `${raw}(${col.precision},${col.scale ?? 0})`;
  return raw;
}

function entityFile(ctx: CodegenContext, table: CgTable, classes: Map<string, string>): string {
  const className = classes.get(table.id) ?? "Entity";
  const imports = new Map<string, Set<string>>();
  const core = (name: string) => addImport(imports, CORE, name);
  core("Entity");

  const relations = tableRelations(ctx.schema, table);
  // Single-column foreign keys are mapped by their relation property, not a scalar one.
  const fkColumns = new Map<string, string>();
  const used = new Set<string>();
  const relProps = new Map(
    relations.map((r) => [r, uniqueName(safeIdentifier(toCamelCase(r.name), TS_RESERVED), used)])
  );
  for (const rel of relations) {
    if (rel.kind === "belongsTo") rel.fk.columns.forEach((c) => fkColumns.set(c, relProps.get(rel) ?? c));
  }
  const props = tsPropNames({ ...table, columns: table.columns.filter((c) => !fkColumns.has(c.name)) }, used);
  const propOf = (column: string) => fkColumns.get(column) ?? props.get(column) ?? column;

  const decorators = [
    `@Entity(${objectLiteral([["tableName", JSON.stringify(table.name)], ["comment", table.comment ? JSON.stringify(table.comment) : undefined]])})`,
  ];
  for (const index of table.indexes) {
    const kind = index.unique ? "Unique" : "Index";
    core(kind);
    decorators.push(`@${kind}({ name: ${JSON.stringify(index.name)}, properties: [${[...new Set(index.columns.map(propOf))].map((p) => JSON.stringify(p)).join(", ")}] })`);
  }

  const lines: string[] = [];
  const autoPk = autoIncrementPk(table);
  for (const col of table.columns) {
    if (fkColumns.has(col.name)) continue;
    const prop = props.get(col.name) ?? col.name;
    const type = tsType(col, { bigintAsString: true });
    if (col.pk) {
      core("PrimaryKey");
      lines.push(`@PrimaryKey(${propertyOptions(col, [["autoincrement", col === autoPk ? "true" : undefined]])})`);
    } else if (col.type === "enum") {
      core("Enum");
      lines.push(`@Enum(${propertyOptions(col, [["items", `[${col.enumValues.map((v) => JSON.stringify(v)).join(", ")}]`]])})`);
    } else {
      core("Property");
      lines.push(`@Property(${propertyOptions(col)})`);
    }
    if (col.nullable) {
      lines.push(`${prop}?: ${type} | null;`, "");
    } else if (col.default) {
      // Opt marks a property the database fills in, so create() does not require it
      core("Opt");
      lines.push(`${prop}!: Opt<${type}>;`, "");
    } else {
      lines.push(`${prop}!: ${type};`, "");
    }
  }

  const relationImports = new Set<string>();
  for (const rel of relations) {
    const other = classes.get(rel.other.id);
    if (!other) continue;
    if (other !== className) relationImports.add(other);
    const prop = relProps.get(rel) ?? rel.name;
    const inverse = tableRelations(ctx.schema, rel.other).find((r) => r.fk === rel.fk && r.kind !== rel.kind);
    const inverseProp = inverse ? toCamelCase(inverse.name) : undefined;
    const isPk = rel.kind === "belongsTo" && rel.fk.columns.every((c) => getColumn(table, c)?.pk);
    if (rel.kind === "belongsTo") {
      const decorator = rel.fk.oneToOne ? "OneToOne" : "ManyToOne";
      core(decorator);
      const joins =
        rel.fk.columns.length === 1
          ? ([
              ["fieldName", JSON.stringify(first(rel.fk.columns))],
              ["referencedColumnNames", first(rel.fk.refColumns) !== "id" ? `[${JSON.stringify(first(rel.fk.refColumns))}]` : undefined],
            ] as Array<[string, string | undefined]>)
          : ([
              ["joinColumns", `[${rel.fk.columns.map((c) => JSON.stringify(c)).join(", ")}]`],
              ["referencedColumnNames", `[${rel.fk.refColumns.map((c) => JSON.stringify(c)).join(", ")}]`],
            ] as Array<[string, string | undefined]>);
      const opts = objectLiteral([
        ["entity", `() => ${other}`],
        ...(rel.fk.oneToOne ? ([["owner", "true"], ["inversedBy", inverseProp ? JSON.stringify(inverseProp) : undefined]] as Array<[string, string | undefined]>) : []),
        ...joins,
        ["primary", isPk ? "true" : undefined],
        ["deleteRule", rel.fk.onDelete ? JSON.stringify(RULE[rel.fk.onDelete]) : undefined],
        ["updateRule", rel.fk.onUpdate ? JSON.stringify(RULE[rel.fk.onUpdate]) : undefined],
        ["nullable", rel.nullable ? "true" : undefined],
      ]);
      lines.push(`@${decorator}(${opts})`, `${prop}${rel.nullable ? "?" : "!"}: ${other}${rel.nullable ? " | null" : ""};`, "");
    } else if (rel.kind === "hasOne") {
      core("OneToOne");
      const mapped = inverse ? `, mappedBy: ${JSON.stringify(toCamelCase(inverse.name))}` : "";
      lines.push(`@OneToOne({ entity: () => ${other}${mapped} })`, `${prop}?: ${other} | null;`, "");
    } else {
      core("OneToMany");
      core("Collection");
      const mapped = inverse ? `, mappedBy: ${JSON.stringify(toCamelCase(inverse.name))}` : "";
      lines.push(`@OneToMany({ entity: () => ${other}${mapped} })`, `${prop} = new Collection<${other}>(this);`, "");
    }
  }
  while (lines[lines.length - 1] === "") lines.pop();

  for (const other of relationImports) addImport(imports, `./${other}`, other);
  return `${tsImportLines(imports)}

${decorators.join("\n")}
export class ${className} {
${lines.map((l) => (l ? `  ${l}` : "")).join("\n")}
}
`;
}

export const mikroOrmTarget: CodegenTarget = {
  id: "mikroorm",
  title: "MikroORM",
  language: "typescript",
  summary: "Decorated entities (v6) and SQL migration classes.",
  docsUrl: "https://mikro-orm.io/docs/defining-entities",
  supportedDbTypes: ["mysql", "postgres", "sqlite", "mssql"],
  produces: { models: true, migrations: true },
  options: [tableNamingOption("preserve")],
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
      readmeFile(mikroOrmTarget, ctx, {
        steps: [
          "Copy `src/entities/*` into your project and register them in `mikro-orm.config.ts` (`entities`).",
          "Copy `src/migrations/*` into the configured migrations folder (default `src/migrations`).",
          "Run `npx mikro-orm migration:up`.",
        ],
        notes: [
          "Entities use decorators from @mikro-orm/core (v6): enable `experimentalDecorators` and `emitDecoratorMetadata`, or use the reflect-metadata/ts-morph metadata provider.",
          "Foreign-key columns are mapped through their relation property (for example `user` for user_id), as MikroORM expects.",
        ],
      })
    );
    return files;
  },
};
