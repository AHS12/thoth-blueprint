import { safeIdentifier, toCamelCase, TS_RESERVED, uniqueName } from "../core/naming";
import { readmeFile } from "../core/readme";
import { tableRelations } from "../core/relations";
import { autoIncrementPk } from "../core/schema";
import { flattenSqlMigrations, planSqlMigrations } from "../core/sql-plan";
import { tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { type CgColumn, type CgForeignKey, type CgTable, type GeneratedFile, type RefAction } from "../core/types";
import { tsDefaultLiteral, tsPropNames } from "../ts/common";

type Dialect = "pg" | "mysql" | "sqlite";

const CORE: Record<Dialect, string> = {
  pg: "drizzle-orm/pg-core",
  mysql: "drizzle-orm/mysql-core",
  sqlite: "drizzle-orm/sqlite-core",
};
const TABLE_FN: Record<Dialect, string> = { pg: "pgTable", mysql: "mysqlTable", sqlite: "sqliteTable" };
const ANY_COLUMN: Record<Dialect, string> = { pg: "AnyPgColumn", mysql: "AnyMySqlColumn", sqlite: "AnySQLiteColumn" };
const ACTION: Record<RefAction, string> = {
  CASCADE: "cascade",
  "SET NULL": "set null",
  RESTRICT: "restrict",
  "NO ACTION": "no action",
  "SET DEFAULT": "set default",
};

interface Emit {
  dialect: Dialect;
  core: Set<string>;
  usesSql: boolean;
  customTypes: Set<string>;
  enums: string[];
  usedNames: Set<string>;
}

const str = (v: string) => JSON.stringify(v);

/** The column builder call, e.g. varchar("email", { length: 255 }). */
function builder(e: Emit, col: CgColumn, enumVar: () => string): string {
  const n = str(col.name);
  const imp = (fn: string) => (e.core.add(fn), fn);
  const opts = (o: string) => (o ? `, ${o}` : "");
  const unsigned = col.unsigned ? ", unsigned: true" : "";
  if (e.dialect === "pg") {
    switch (col.type) {
      case "string":
        return `${imp("varchar")}(${n}${opts(col.length ? `{ length: ${col.length} }` : "")})`;
      case "char":
        return `${imp("char")}(${n}${opts(col.length ? `{ length: ${col.length} }` : "")})`;
      case "text":
      case "mediumText":
      case "longText":
        return `${imp("text")}(${n})`;
      case "tinyInt":
      case "smallInt":
        return `${imp("smallint")}(${n})`;
      case "int":
      case "year":
        return `${imp("integer")}(${n})`;
      case "bigInt":
        return `${imp("bigint")}(${n}, { mode: "number" })`;
      case "decimal":
        return `${imp("numeric")}(${n}${opts(col.precision ? `{ precision: ${col.precision}, scale: ${col.scale ?? 0} }` : "")})`;
      case "float":
        return `${imp("real")}(${n})`;
      case "double":
        return `${imp("doublePrecision")}(${n})`;
      case "boolean":
        return `${imp("boolean")}(${n})`;
      case "date":
        return `${imp("date")}(${n})`;
      case "time":
        return `${imp("time")}(${n})`;
      case "dateTime":
      case "timestamp":
        return `${imp("timestamp")}(${n})`;
      case "dateTimeTz":
        return `${imp("timestamp")}(${n}, { withTimezone: true })`;
      case "json":
        return `${imp(/^jsonb/i.test(col.rawType) ? "jsonb" : "json")}(${n})`;
      case "uuid":
        return `${imp("uuid")}(${n})`;
      case "binary":
        e.customTypes.add("bytea");
        return `bytea(${n})`;
      case "enum":
        return `${enumVar()}(${n})`;
      case "set":
        return `${imp("text")}(${n})`;
    }
  }
  if (e.dialect === "mysql") {
    switch (col.type) {
      case "string":
        return `${imp("varchar")}(${n}, { length: ${col.length ?? 255} })`;
      case "char":
        return `${imp("char")}(${n}${opts(col.length ? `{ length: ${col.length} }` : "")})`;
      case "text":
        return `${imp("text")}(${n})`;
      case "mediumText":
        return `${imp("mediumtext")}(${n})`;
      case "longText":
        return `${imp("longtext")}(${n})`;
      case "tinyInt":
        return `${imp("tinyint")}(${n}${opts(col.unsigned ? "{ unsigned: true }" : "")})`;
      case "smallInt":
        return `${imp("smallint")}(${n}${opts(col.unsigned ? "{ unsigned: true }" : "")})`;
      case "int":
        return `${imp("int")}(${n}${opts(col.unsigned ? "{ unsigned: true }" : "")})`;
      case "bigInt":
        return `${imp("bigint")}(${n}, { mode: "number"${unsigned} })`;
      case "decimal":
        return `${imp("decimal")}(${n}${opts(col.precision ? `{ precision: ${col.precision}, scale: ${col.scale ?? 0} }` : "")})`;
      case "float":
        return `${imp("float")}(${n})`;
      case "double":
        return `${imp("double")}(${n})`;
      case "boolean":
        return `${imp("boolean")}(${n})`;
      case "date":
        return `${imp("date")}(${n})`;
      case "time":
        return `${imp("time")}(${n})`;
      case "dateTime":
      case "dateTimeTz":
        return `${imp("datetime")}(${n})`;
      case "timestamp":
        return `${imp("timestamp")}(${n})`;
      case "year":
        return `${imp("year")}(${n})`;
      case "json":
        return `${imp("json")}(${n})`;
      case "uuid":
        return `${imp("varchar")}(${n}, { length: 36 })`;
      case "binary":
        e.customTypes.add("blob");
        return `blob(${n})`;
      case "enum":
        return `${imp("mysqlEnum")}(${n}, [${col.enumValues.map(str).join(", ")}])`;
      case "set":
        return `${imp("varchar")}(${n}, { length: 255 })`;
    }
  }
  // SQLite
  switch (col.type) {
    case "tinyInt":
    case "smallInt":
    case "int":
    case "bigInt":
    case "year":
      return `${imp("integer")}(${n})`;
    case "boolean":
      return `${imp("integer")}(${n}, { mode: "boolean" })`;
    case "float":
    case "double":
      return `${imp("real")}(${n})`;
    case "decimal":
      return `${imp("numeric")}(${n})`;
    case "json":
      return `${imp("text")}(${n}, { mode: "json" })`;
    case "binary":
      return `${imp("blob")}(${n}, { mode: "buffer" })`;
    case "enum":
      return `${imp("text")}(${n}, { enum: [${col.enumValues.map(str).join(", ")}] })`;
    default:
      return `${imp("text")}(${n})`;
  }
}

function modifiers(e: Emit, table: CgTable, col: CgColumn): string {
  const parts: string[] = [];
  const autoPk = autoIncrementPk(table) === col;
  if (autoPk) {
    if (e.dialect === "pg") parts.push(".primaryKey()", ".generatedByDefaultAsIdentity()");
    else if (e.dialect === "mysql") parts.push(".autoincrement()", ".primaryKey()");
    else parts.push(".primaryKey({ autoIncrement: true })");
    return parts.join("");
  }
  if (col.pk && table.primaryKey.length === 1) parts.push(".primaryKey()");
  if (!col.nullable && !(col.pk && table.primaryKey.length === 1)) parts.push(".notNull()");
  if (col.unique) parts.push(".unique()");
  // numeric/decimal columns hold strings in Drizzle
  const literal =
    col.type === "decimal" && col.default?.kind === "number" && e.dialect !== "sqlite"
      ? JSON.stringify(String(col.default.value))
      : tsDefaultLiteral(col);
  if (literal !== null) parts.push(`.default(${literal})`);
  else if (col.default?.kind === "expression") {
    const expr = col.default.value;
    if (/^(CURRENT_TIMESTAMP|now\(\))$/i.test(expr) && e.dialect !== "sqlite" && ["timestamp", "dateTime", "dateTimeTz"].includes(col.type)) {
      parts.push(".defaultNow()");
    } else {
      e.usesSql = true;
      parts.push(`.default(sql\`${expr.replace(/`/g, "\\`").replace(/\$\{/g, "\\${")}\`)`);
    }
  }
  return parts.join("");
}

function tableVar(table: CgTable, used: Set<string>): string {
  return uniqueName(safeIdentifier(toCamelCase(table.name) || "table", TS_RESERVED), used);
}

function generateSchema(ctx: CodegenContext, dialect: Dialect): string {
  const e: Emit = { dialect, core: new Set([TABLE_FN[dialect]]), usesSql: false, customTypes: new Set(), enums: [], usedNames: new Set(["relations", "sql"]) };
  const vars = new Map<string, string>();
  for (const t of ctx.schema.tables) vars.set(t.id, tableVar(t, e.usedNames));
  const propsById = new Map(ctx.schema.tables.map((t) => [t.id, tsPropNames(t)]));
  const ref = (tableId: string, column: string) => `${vars.get(tableId)}.${propsById.get(tableId)?.get(column) ?? column}`;

  const blocks: string[] = [];
  for (const table of ctx.schema.tables) {
    const v = vars.get(table.id) ?? "table";
    const props = propsById.get(table.id) ?? new Map<string, string>();
    const columnLines: string[] = [];
    for (const col of table.columns) {
      const enumVar = () => {
        const name = uniqueName(`${toCamelCase(`${table.name}_${col.name}`)}Enum`, e.usedNames);
        e.core.add("pgEnum");
        e.enums.push(`export const ${name} = pgEnum(${str(`${table.name}_${col.name}_enum`)}, [${col.enumValues.map(str).join(", ")}]);`);
        return name;
      };
      let line = `${props.get(col.name)}: ${builder(e, col, enumVar)}${modifiers(e, table, col)}`;
      const fk = table.foreignKeys.find((f) => f.columns.length === 1 && f.columns[0] === col.name);
      if (fk && ctx.options.foreignKeys) {
        e.core.add(ANY_COLUMN[dialect]);
        const actions = [
          fk.onDelete ? `onDelete: ${str(ACTION[fk.onDelete])}` : "",
          fk.onUpdate ? `onUpdate: ${str(ACTION[fk.onUpdate])}` : "",
        ].filter(Boolean);
        line += `.references((): ${ANY_COLUMN[dialect]} => ${ref(fk.refTableId, fk.refColumns[0] ?? "")}${actions.length > 0 ? `, { ${actions.join(", ")} }` : ""})`;
      }
      if (col.comment) columnLines.push(`// ${col.comment.replace(/\n/g, " ")}`);
      columnLines.push(`${line},`);
    }

    const extras: string[] = [];
    if (table.primaryKey.length > 1) {
      e.core.add("primaryKey");
      extras.push(`primaryKey({ columns: [${table.primaryKey.map((c) => `t.${props.get(c)}`).join(", ")}] }),`);
    }
    for (const index of table.indexes) {
      const fn = index.unique ? "uniqueIndex" : "index";
      e.core.add(fn);
      extras.push(`${fn}(${str(index.name)}).on(${index.columns.map((c) => `t.${props.get(c)}`).join(", ")}),`);
    }
    if (ctx.options.foreignKeys) {
      for (const fk of table.foreignKeys.filter((f: CgForeignKey) => f.columns.length > 1)) {
        e.core.add("foreignKey");
        let line = `foreignKey({ columns: [${fk.columns.map((c) => `t.${props.get(c)}`).join(", ")}], foreignColumns: [${fk.refColumns.map((c) => ref(fk.refTableId, c)).join(", ")}]${fk.constraintName ? `, name: ${str(fk.constraintName)}` : ""} })`;
        if (fk.onDelete) line += `.onDelete(${str(ACTION[fk.onDelete])})`;
        if (fk.onUpdate) line += `.onUpdate(${str(ACTION[fk.onUpdate])})`;
        extras.push(`${line},`);
      }
    }
    const comment = table.comment ? `/** ${table.comment.replace(/\*\//g, "* /")} */\n` : "";
    blocks.push(
      `${comment}export const ${v} = ${TABLE_FN[dialect]}(\n  ${str(table.name)},\n  {\n${columnLines.map((l) => `    ${l}`).join("\n")}\n  }${
        extras.length > 0 ? `,\n  (t) => [\n${extras.map((l) => `    ${l}`).join("\n")}\n  ]` : ""
      }\n);`
    );
  }

  // relations()
  const relationBlocks: string[] = [];
  const pairCount = new Map<string, number>();
  for (const fk of ctx.schema.foreignKeys) {
    const key = [fk.tableId, fk.refTableId].sort().join("|");
    pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
  }
  const relationName = (fk: CgForeignKey) => {
    const key = [fk.tableId, fk.refTableId].sort().join("|");
    return (pairCount.get(key) ?? 0) > 1 || fk.tableId === fk.refTableId
      ? `, relationName: ${str(fk.constraintName ?? `${fk.table}_${fk.columns.join("_")}`)}`
      : "";
  };
  for (const table of ctx.schema.tables) {
    const rels = tableRelations(ctx.schema, table);
    if (rels.length === 0) continue;
    const v = vars.get(table.id) ?? "table";
    const helpers = new Set<string>();
    const lines = rels.map((rel) => {
      const other = vars.get(rel.other.id) ?? "table";
      const name = toCamelCase(rel.name);
      if (rel.kind === "belongsTo") {
        helpers.add("one");
        return `${name}: one(${other}, { fields: [${rel.fk.columns.map((c) => ref(table.id, c)).join(", ")}], references: [${rel.fk.refColumns.map((c) => ref(rel.other.id, c)).join(", ")}]${relationName(rel.fk)} }),`;
      }
      const rn = relationName(rel.fk);
      if (rel.kind === "hasOne") {
        helpers.add("one");
        return `${name}: one(${other}${rn ? `, {${rn.slice(1)} }` : ""}),`;
      }
      helpers.add("many");
      return `${name}: many(${other}${rn ? `, {${rn.slice(1)} }` : ""}),`;
    });
    const relVar = uniqueName(`${v}Relations`, e.usedNames);
    relationBlocks.push(`export const ${relVar} = relations(${v}, ({ ${[...helpers].sort().join(", ")} }) => ({\n${lines.map((l) => `  ${l}`).join("\n")}\n}));`);
  }

  const customTypes: string[] = [];
  if (e.customTypes.size > 0) e.core.add("customType");
  if (e.customTypes.has("bytea")) {
    customTypes.push(`const bytea = customType<{ data: Buffer }>({\n  dataType() {\n    return "bytea";\n  },\n});`);
  }
  if (e.customTypes.has("blob")) {
    customTypes.push(`const blob = customType<{ data: Buffer }>({\n  dataType() {\n    return "blob";\n  },\n});`);
  }

  const ormImports = [relationBlocks.length > 0 ? "relations" : "", e.usesSql ? "sql" : ""].filter(Boolean);
  const typeImports = [...e.core].filter((n) => n.startsWith("Any"));
  const valueImports = [...e.core].filter((n) => !n.startsWith("Any")).sort();
  const header = [
    ormImports.length > 0 ? `import { ${ormImports.join(", ")} } from "drizzle-orm";` : "",
    typeImports.length > 0 ? `import type { ${typeImports.join(", ")} } from "${CORE[dialect]}";` : "",
    `import { ${valueImports.join(", ")} } from "${CORE[dialect]}";`,
  ].filter(Boolean);

  return [header.join("\n"), ...customTypes, ...e.enums, ...blocks, ...relationBlocks].join("\n\n") + "\n";
}

const DIALECT: Record<string, Dialect> = { postgres: "pg", mysql: "mysql", sqlite: "sqlite" };
const KIT_DIALECT: Record<Dialect, string> = { pg: "postgresql", mysql: "mysql", sqlite: "sqlite" };

export const drizzleTarget: CodegenTarget = {
  id: "drizzle",
  title: "Drizzle ORM",
  language: "typescript",
  summary: "schema.ts with tables and relations, plus a drizzle-kit SQL migration.",
  docsUrl: "https://orm.drizzle.team/docs/sql-schema-declaration",
  supportedDbTypes: ["postgres", "mysql", "sqlite"],
  produces: { models: true, migrations: true },
  options: [tableNamingOption("preserve")],
  generate(ctx) {
    const dialect = DIALECT[ctx.schema.dbType] ?? "pg";
    const files: GeneratedFile[] = [];
    if (ctx.options.models) {
      files.push({ path: "src/db/schema.ts", content: generateSchema(ctx, dialect) });
      files.push({
        path: "drizzle.config.ts",
        content: `import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "${KIT_DIALECT[dialect]}",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
`,
      });
    }
    if (ctx.options.migrations) {
      const { up } = flattenSqlMigrations(planSqlMigrations(ctx));
      files.push({ path: "drizzle/0000_init.sql", content: up.map((s) => `${s};`).join("\n--> statement-breakpoint\n") + "\n" });
      files.push({
        path: "drizzle/meta/_journal.json",
        content:
          JSON.stringify(
            {
              version: "7",
              dialect: KIT_DIALECT[dialect],
              entries: [{ idx: 0, version: "7", when: ctx.now.getTime(), tag: "0000_init", breakpoints: true }],
            },
            null,
            2
          ) + "\n",
      });
    }
    files.push(
      readmeFile(drizzleTarget, ctx, {
        steps: [
          "Copy `src/db/schema.ts` and `drizzle.config.ts` into your project and set `DATABASE_URL`.",
          "For a new database, apply the initial migration with `npx drizzle-kit migrate` (or `npx drizzle-kit push` to sync from schema.ts).",
          "For later changes, edit schema.ts and run `npx drizzle-kit generate`.",
        ],
        notes: [
          "The `drizzle` folder has no snapshot file, so the first `drizzle-kit generate` after this one compares against an empty schema. Run `drizzle-kit pull` against the migrated database if you need a snapshot.",
          "Column comments are kept as code comments: Drizzle schemas have no column comments.",
        ],
      })
    );
    return files;
  },
};
