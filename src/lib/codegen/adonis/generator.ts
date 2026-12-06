import { modelClassNames, safeIdentifier, toCamelCase, toSnakeCase, TS_RESERVED, uniqueName } from "../core/naming";
import { readmeFile } from "../core/readme";
import { tableRelations } from "../core/relations";
import { autoIncrementPk, first } from "../core/schema";
import { tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { addSeconds, sq } from "../core/text";
import { type CgColumn, type CgForeignKey, type CgTable, type GeneratedFile } from "../core/types";
import { tsPropNames, tsType } from "../ts/common";

// --- Migrations (knex schema builder) ---------------------------------------

const list = (names: string[]) => (names.length === 1 ? sq(names[0] ?? "") : `[${names.map(sq).join(", ")}]`);

function knexType(col: CgColumn, dbType: string): string {
  const n = sq(col.name);
  switch (col.type) {
    case "string":
      return `string(${n}${col.length ? `, ${col.length}` : ""})`;
    case "char":
      return `specificType(${n}, ${sq(`char(${col.length ?? 1})`)})`;
    case "text":
      return `text(${n})`;
    case "mediumText":
      return `text(${n}, 'mediumtext')`;
    case "longText":
      return `text(${n}, 'longtext')`;
    case "tinyInt":
      return `tinyint(${n})`;
    case "smallInt":
      return `smallint(${n})`;
    case "int":
      return `integer(${n})`;
    case "bigInt":
      return `bigInteger(${n})`;
    case "decimal":
      return col.precision ? `decimal(${n}, ${col.precision}, ${col.scale ?? 0})` : `decimal(${n})`;
    case "float":
      return `float(${n})`;
    case "double":
      return `double(${n})`;
    case "boolean":
      return `boolean(${n})`;
    case "date":
      return `date(${n})`;
    case "time":
      return `time(${n})`;
    case "dateTime":
      return `datetime(${n})`;
    case "dateTimeTz":
      return `timestamp(${n}, { useTz: true })`;
    case "timestamp":
      return `timestamp(${n})`;
    case "year":
      return dbType === "mysql" ? `specificType(${n}, 'year')` : `integer(${n})`;
    case "json":
      return /^jsonb/i.test(col.rawType) ? `jsonb(${n})` : `json(${n})`;
    case "uuid":
      return `uuid(${n})`;
    case "binary":
      return `binary(${n})`;
    case "enum":
      return `enum(${n}, [${col.enumValues.map(sq).join(", ")}])`;
    case "set":
      return dbType === "mysql"
        ? `specificType(${n}, ${sq(`set(${col.enumValues.map((v) => `'${v.replace(/'/g, "''")}'`).join(",")})`)})`
        : `string(${n})`;
  }
}

function columnLine(table: CgTable, col: CgColumn, dbType: string): string {
  if (autoIncrementPk(table) === col) {
    return `table.${col.type === "bigInt" ? "bigIncrements" : "increments"}(${sq(col.name)})${col.comment ? `.comment(${sq(col.comment)})` : ""}`;
  }
  let line = `table.${knexType(col, dbType)}`;
  if (col.unsigned && /Int|int/.test(col.type)) line += ".unsigned()";
  line += col.nullable ? ".nullable()" : ".notNullable()";
  if (col.pk && table.primaryKey.length === 1) line += ".primary()";
  if (col.unique) line += ".unique()";
  const d = col.default;
  if (d) {
    if (d.kind === "string") line += `.defaultTo(${sq(d.value)})`;
    else if (d.kind === "number") line += `.defaultTo(${d.value})`;
    else if (d.kind === "boolean") line += `.defaultTo(${d.value})`;
    else if (d.kind === "expression") {
      line += /^CURRENT_TIMESTAMP(\(\))?$|^now\(\)$/i.test(d.value) ? ".defaultTo(this.now())" : `.defaultTo(this.raw(${sq(d.value)}))`;
    }
  }
  if (col.comment) line += `.comment(${sq(col.comment)})`;
  return line;
}

function foreignLine(fk: CgForeignKey): string {
  let line = `table.foreign(${list(fk.columns)}${fk.constraintName ? `, ${sq(fk.constraintName)}` : ""}).references(${list(fk.refColumns)}).inTable(${sq(fk.refTable)})`;
  if (fk.onDelete) line += `.onDelete(${sq(fk.onDelete)})`;
  if (fk.onUpdate) line += `.onUpdate(${sq(fk.onUpdate)})`;
  return line;
}

function migrationFile(path: string, tableName: string, up: string[], down: string[], create: boolean): GeneratedFile {
  const ind = (lines: string[], pad: string) => lines.map((l) => (l ? pad + l : l)).join("\n");
  const upBody = create
    ? `this.schema.createTable(this.tableName, (table) => {\n${ind(up, "      ")}\n    })`
    : up.join("\n");
  const downBody = create ? "this.schema.dropTable(this.tableName)" : down.join("\n");
  return {
    path,
    content: `import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = ${sq(tableName)}

  async up() {
    ${create ? upBody : ind(upBody.split("\n"), "    ").trimStart()}
  }

  async down() {
    ${create ? downBody : ind(downBody.split("\n"), "    ").trimStart()}
  }
}
`,
  };
}

function migrations(ctx: CodegenContext): GeneratedFile[] {
  const files: GeneratedFile[] = [];
  const later: CgForeignKey[] = [];
  ctx.schema.tables.forEach((table, i) => {
    const lines = table.columns.map((c) => columnLine(table, c, ctx.schema.dbType));
    if (table.primaryKey.length > 1) lines.push(`table.primary(${list(table.primaryKey)})`);
    for (const index of table.indexes) {
      lines.push(`table.${index.unique ? "unique" : "index"}(${list(index.columns)}, ${index.unique ? `{ indexName: ${sq(index.name)} }` : sq(index.name)})`);
    }
    if (ctx.options.foreignKeys) {
      for (const fk of table.foreignKeys) {
        if (fk.deferred) later.push(fk);
        else lines.push(foreignLine(fk));
      }
    }
    if (table.comment) lines.push(`table.comment(${sq(table.comment)})`);
    const stamp = addSeconds(ctx.now, i).getTime();
    files.push(migrationFile(`database/migrations/${stamp}_create_${toSnakeCase(table.name) || "table"}_table.ts`, table.name, lines, [], true));
  });
  if (later.length > 0) {
    const tables = [...new Set(later.map((fk) => fk.table))];
    const up = tables.flatMap((t) => [
      `this.schema.alterTable(${sq(t)}, (table) => {`,
      ...later.filter((fk) => fk.table === t).map((fk) => `  ${foreignLine(fk)}`),
      "})",
    ]);
    const down = tables.flatMap((t) => [
      `this.schema.alterTable(${sq(t)}, (table) => {`,
      ...later.filter((fk) => fk.table === t).map((fk) => `  table.dropForeign(${list(fk.columns)}${fk.constraintName ? `, ${sq(fk.constraintName)}` : ""})`),
      "})",
    ]);
    const stamp = addSeconds(ctx.now, ctx.schema.tables.length).getTime();
    files.push(migrationFile(`database/migrations/${stamp}_add_foreign_keys.ts`, first(tables), up, down, false));
  }
  return files;
}

// --- Models -----------------------------------------------------------------

function modelFile(ctx: CodegenContext, table: CgTable, classes: Map<string, string>): string {
  const className = classes.get(table.id) ?? "Model";
  const used = new Set<string>(["table", "primaryKey", "connection"]);
  const props = tsPropNames(table, used);
  const orm = new Set<string>(["BaseModel", "column"]);
  const relTypes = new Set<string>();
  const modelImports = new Set<string>();
  let usesDateTime = false;
  const lines: string[] = [];

  if (toSnakeCase(className) + "s" !== table.name) lines.push(`static table = ${sq(table.name)}`, "");

  for (const col of table.columns) {
    const prop = props.get(col.name) ?? col.name;
    const opts: string[] = [];
    if (col.pk) opts.push("isPrimary: true");
    // Lucid maps camelCase properties to snake_case columns; rename only when that differs.
    if (toSnakeCase(prop) !== col.name) opts.push(`columnName: ${sq(col.name)}`);
    const isDate = col.type === "date";
    const isDateTime = col.type === "dateTime" || col.type === "dateTimeTz" || col.type === "timestamp";
    let decorator = "@column";
    if (isDate || isDateTime) {
      usesDateTime = true;
      decorator = isDate ? "@column.date" : "@column.dateTime";
      if (col.name === "created_at") opts.push("autoCreate: true");
      if (col.name === "updated_at") opts.push("autoCreate: true", "autoUpdate: true");
    }
    const type = isDate || isDateTime ? "DateTime" : tsType(col, { bigintAsString: false });
    lines.push(`${decorator}(${opts.length > 0 ? `{ ${opts.join(", ")} }` : ""})`, `declare ${prop}: ${type}${col.nullable ? " | null" : ""}`, "");
  }

  for (const rel of tableRelations(ctx.schema, table)) {
    const other = classes.get(rel.other.id);
    if (!other) continue;
    const prop = uniqueName(safeIdentifier(toCamelCase(rel.name), TS_RESERVED), used);
    if (rel.fk.columns.length > 1) {
      lines.push(`// ${prop}: composite foreign key (${rel.fk.columns.join(", ")}) is not supported by Lucid relationships.`, "");
      continue;
    }
    if (other !== className) modelImports.add(other);
    const childTable = rel.kind === "belongsTo" ? table : rel.other;
    const parentTable = rel.kind === "belongsTo" ? rel.other : table;
    const fkProp = tsPropNames(childTable).get(first(rel.fk.columns)) ?? first(rel.fk.columns);
    const keyProp = tsPropNames(parentTable).get(first(rel.fk.refColumns)) ?? first(rel.fk.refColumns);
    const opts = [`foreignKey: ${sq(fkProp)}`];
    const fn = rel.kind;
    const type = rel.kind === "belongsTo" ? "BelongsTo" : rel.kind === "hasOne" ? "HasOne" : "HasMany";
    // localKey is the referenced key: on the related model for belongsTo, on this model otherwise
    if (keyProp !== "id") opts.push(`localKey: ${sq(keyProp)}`);
    orm.add(fn);
    relTypes.add(type);
    lines.push(`@${fn}(() => ${other}, { ${opts.join(", ")} })`, `declare ${prop}: ${type}<typeof ${other}>`, "");
  }
  while (lines[lines.length - 1] === "") lines.pop();

  const header = [
    ...(usesDateTime ? ["import { DateTime } from 'luxon'"] : []),
    `import { ${[...orm].sort().join(", ")} } from '@adonisjs/lucid/orm'`,
    ...(relTypes.size > 0 ? [`import type { ${[...relTypes].sort().join(", ")} } from '@adonisjs/lucid/types/relations'`] : []),
    ...[...modelImports].sort().map((m) => `import ${m} from '#models/${toSnakeCase(m)}'`),
  ];
  return `${header.join("\n")}

export default class ${className} extends BaseModel {
${lines.map((l) => (l ? `  ${l}` : "")).join("\n")}
}
`;
}

export const adonisTarget: CodegenTarget = {
  id: "adonis",
  title: "AdonisJS Lucid",
  language: "typescript",
  summary: "Lucid migrations (knex schema builder) and BaseModel classes.",
  docsUrl: "https://lucid.adonisjs.com/docs/migrations",
  supportedDbTypes: ["mysql", "postgres", "sqlite", "mssql"],
  produces: { models: true, migrations: true },
  options: [tableNamingOption("snake")],
  generate(ctx) {
    const files: GeneratedFile[] = [];
    if (ctx.options.migrations) files.push(...migrations(ctx));
    if (ctx.options.models) {
      const classes = modelClassNames(ctx.schema.tables, TS_RESERVED, true);
      for (const table of ctx.schema.tables) {
        const name = classes.get(table.id) ?? "Model";
        files.push({ path: `app/models/${toSnakeCase(name)}.ts`, content: modelFile(ctx, table, classes) });
      }
    }
    files.push(
      readmeFile(adonisTarget, ctx, {
        steps: [
          "Copy `database/migrations/*` and `app/models/*` into your AdonisJS 6 project.",
          "Run `node ace migration:run`.",
        ],
        notes: ["Models import each other through the `#models/*` subpath import that new AdonisJS apps define."],
      })
    );
    return files;
  },
};
