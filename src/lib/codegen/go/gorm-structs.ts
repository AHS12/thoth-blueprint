// GORM-tagged model structs, used by the GORM and Goravel generators.

import { type Relation, tableRelations } from "../core/relations";
import { autoIncrementPk, getColumn, isIntegerType, tableById } from "../core/schema";
import { type CgColumn, type CgSchema, type CgTable } from "../core/types";
import { alignFields, goExportedName, goFieldNames, goImports, goIntType, type GoType } from "./common";

export type GormFlavor = "gorm" | "goravel";

const CARBON = "github.com/goravel/framework/support/carbon";

function baseType(col: CgColumn, flavor: GormFlavor): GoType {
  switch (col.type) {
    case "tinyInt":
    case "smallInt":
    case "int":
    case "bigInt":
      return { type: goIntType(col), imports: [] };
    case "year":
      return { type: "int16", imports: [] };
    case "float":
      return { type: "float32", imports: [] };
    case "double":
      return { type: "float64", imports: [] };
    case "decimal":
      return { type: "decimal.Decimal", imports: ["github.com/shopspring/decimal"] };
    case "boolean":
      return { type: "bool", imports: [] };
    case "date":
    case "dateTime":
    case "dateTimeTz":
    case "timestamp":
      return flavor === "goravel"
        ? { type: col.type === "date" ? "carbon.Date" : "carbon.DateTime", imports: [CARBON] }
        : { type: "time.Time", imports: ["time"] };
    case "json":
      return { type: "datatypes.JSON", imports: ["gorm.io/datatypes"] };
    case "uuid":
      return { type: "uuid.UUID", imports: ["github.com/google/uuid"] };
    case "binary":
      return { type: "[]byte", imports: [] };
    default:
      return { type: "string", imports: [] };
  }
}

/** Nullable columns become pointers, except slices and JSON which already have a nil value. */
function fieldType(col: CgColumn, flavor: GormFlavor): GoType {
  const t = baseType(col, flavor);
  if (col.nullable && !t.type.startsWith("[]") && t.type !== "datatypes.JSON") {
    return { type: `*${t.type}`, imports: t.imports };
  }
  return t;
}

function gormDefault(col: CgColumn): string | null {
  const d = col.default;
  if (!d) return null;
  switch (d.kind) {
    case "string":
      return `'${d.value.replace(/'/g, "''").replace(/;/g, "\\;")}'`;
    case "number":
      return String(d.value);
    case "boolean":
      return d.value ? "true" : "false";
    case "null":
      return null;
    case "expression":
      return `${d.value.replace(/;/g, "\\;")}`;
  }
}

function columnTag(table: CgTable, col: CgColumn): string {
  const parts = [`column:${col.name}`];
  if (col.pk) parts.push("primaryKey");
  if (col.pk && table.primaryKey.length === 1 && !col.autoIncrement && isIntegerType(col.type)) {
    parts.push("autoIncrement:false");
  } else if (col.autoIncrement && !col.pk) {
    parts.push("autoIncrement");
  }
  if ((col.type === "string" || col.type === "char") && col.length) parts.push(`size:${col.length}`);
  if (col.type === "decimal" && col.precision) {
    parts.push(`precision:${col.precision}`, `scale:${col.scale ?? 0}`);
  }
  if (col.type === "enum" || col.type === "set") {
    parts.push(`type:${col.type}(${col.enumValues.map((v) => `'${v.replace(/'/g, "''")}'`).join(",")})`);
  }
  if (!col.nullable && !col.pk) parts.push("not null");
  if (col.unique) parts.push("unique");
  const def = gormDefault(col);
  if (def !== null) parts.push(`default:${def}`);
  for (const index of table.indexes) {
    const pos = index.columns.indexOf(col.name);
    if (pos === -1) continue;
    const kind = index.unique ? "uniqueIndex" : "index";
    parts.push(index.columns.length > 1 ? `${kind}:${index.name},priority:${pos + 1}` : `${kind}:${index.name}`);
  }
  if (col.comment) parts.push(`comment:${col.comment.replace(/[;"`]/g, " ")}`);
  return `\`gorm:"${parts.join(";")}" json:"${col.name}"\``;
}

function relationField(
  rel: Relation,
  models: Map<string, string>,
  fields: (tableId: string) => Map<string, string> | undefined
): [string, string, string] | null {
  const other = models.get(rel.other.id);
  if (!other) return null;
  const name = goExportedName(rel.name);
  const childFields = fields(rel.fk.tableId);
  const parentFields = fields(rel.fk.refTableId);
  const fkFields = rel.fk.columns.map((c) => childFields?.get(c) ?? goExportedName(c)).join(",");
  const refFields = rel.fk.refColumns.map((c) => parentFields?.get(c) ?? goExportedName(c)).join(",");
  const tag = [`foreignKey:${fkFields}`, `references:${refFields}`];
  if (rel.kind === "belongsTo" && (rel.fk.onDelete || rel.fk.onUpdate)) {
    const actions = [
      rel.fk.onUpdate ? `OnUpdate:${rel.fk.onUpdate}` : "",
      rel.fk.onDelete ? `OnDelete:${rel.fk.onDelete}` : "",
    ].filter(Boolean);
    tag.push(`constraint:${actions.join(",")}`);
  }
  const type = rel.kind === "hasMany" ? `[]${other}` : `*${other}`;
  const json = `json:"${rel.name},omitempty"`;
  return [name, type, `\`gorm:"${tag.join(";")}" ${json}\``];
}

const fieldNameCache = new WeakMap<CgSchema, Map<string, Map<string, string>>>();

function cachedFieldNames(schema: CgSchema, tableId: string): Map<string, string> | undefined {
  let perTable = fieldNameCache.get(schema);
  if (!perTable) {
    perTable = new Map();
    fieldNameCache.set(schema, perTable);
  }
  let names = perTable.get(tableId);
  if (!names) {
    const table = tableById(schema, tableId);
    if (!table) return undefined;
    names = goFieldNames(table);
    perTable.set(tableId, names);
  }
  return names;
}

export interface GormStructOptions {
  flavor: GormFlavor;
  packageName: string;
  /** Model struct names per table id. */
  models: Map<string, string>;
}

/** One Go file holding the model struct and its TableName() method. */
export function gormModelFile(schema: CgSchema, table: CgTable, opts: GormStructOptions): string {
  const modelName = opts.models.get(table.id) ?? goExportedName(table.name);
  const imports = new Set<string>();
  const rows: Array<[string, string, string]> = [];
  const used = new Set<string>();
  const embeds: string[] = [];

  // Goravel: orm.Model = ID (auto-increment) + created_at/updated_at; orm.SoftDeletes = deleted_at
  const skip = new Set<string>();
  if (opts.flavor === "goravel") {
    const pk = autoIncrementPk(table);
    const created = getColumn(table, "created_at");
    const updated = getColumn(table, "updated_at");
    if (pk?.name === "id" && created && updated) {
      embeds.push("orm.Model");
      skip.add("id").add("created_at").add("updated_at");
      used.add("ID").add("CreatedAt").add("UpdatedAt");
    }
    if (getColumn(table, "deleted_at")) {
      embeds.push("orm.SoftDeletes");
      skip.add("deleted_at");
      used.add("DeletedAt");
    }
    if (embeds.length > 0) imports.add("github.com/goravel/framework/database/orm");
  }

  const fieldNames = goFieldNames(table, used);
  for (const col of table.columns) {
    if (skip.has(col.name)) continue;
    const name = fieldNames.get(col.name) ?? goExportedName(col.name);
    if (opts.flavor === "gorm" && col.name === "deleted_at" && col.nullable && col.type !== "date") {
      imports.add("gorm.io/gorm");
      rows.push([name, "gorm.DeletedAt", columnTag(table, col)]);
      continue;
    }
    const t = fieldType(col, opts.flavor);
    t.imports.forEach((i) => imports.add(i));
    rows.push([name, t.type, columnTag(table, col)]);
  }

  // Field names of the tables on the other side of each relation, computed once per schema
  const fieldsOf = (id: string) => (id === table.id ? fieldNames : cachedFieldNames(schema, id));
  // orm.Model provides ID for references to it
  if (skip.has("id")) fieldNames.set("id", "ID");

  const relRows: Array<[string, string, string]> = [];
  for (const rel of tableRelations(schema, table)) {
    const row = relationField(rel, opts.models, fieldsOf);
    if (row) relRows.push(row);
  }

  const body = [
    ...embeds.map((e) => `\t${e}`),
    ...(embeds.length > 0 && rows.length > 0 ? [""] : []),
    ...alignFields(rows),
    ...(relRows.length > 0 ? ["", ...alignFields(relRows)] : []),
  ];

  const comment = table.comment ? `// ${modelName} ${table.comment.replace(/\n/g, " ")}\n` : `// ${modelName} maps the ${table.name} table.\n`;
  return `package ${opts.packageName}

${goImports(imports)}${comment}type ${modelName} struct {
${body.join("\n")}
}

// TableName returns the table name for ${modelName}.
func (${modelName}) TableName() string {
\treturn "${table.name.replace(/"/g, '\\"')}"
}
`;
}
