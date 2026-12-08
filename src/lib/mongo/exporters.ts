import { type AppNode, type Column, type Diagram } from "@/lib/types";
import { fieldPath } from "./fields";
import { primaryKeyColumn } from "./references";

/**
 * MongoDB exporters: `$jsonSchema` validators, a `mongosh` script that creates
 * the collections with those validators and their indexes, and Mongoose
 * models. All three are candidate artifacts to review, not migrations.
 */

type JsonSchemaNode = {
  bsonType?: string | string[];
  required?: string[];
  properties?: Record<string, JsonSchemaNode>;
  items?: JsonSchemaNode;
  enum?: unknown[];
  description?: string;
  additionalProperties?: boolean;
};

const BSON_TYPE: Record<string, string> = {
  ObjectId: "objectId",
  UUID: "binData",
  String: "string",
  Int32: "int",
  Int64: "long",
  Double: "double",
  Decimal128: "decimal",
  Boolean: "bool",
  Date: "date",
  Timestamp: "timestamp",
  Binary: "binData",
  Object: "object",
  Array: "array",
};

const POINT_SCHEMA: JsonSchemaNode = {
  bsonType: "object",
  required: ["type", "coordinates"],
  properties: {
    type: { enum: ["Point"] },
    coordinates: { bsonType: "array", items: { bsonType: "double" } },
  },
};

const tablesOf = (diagram: Diagram) => (diagram.data.nodes ?? []).filter((n) => n.type === "table" && !n.data.isDeleted);

const childrenOf = (columns: readonly Column[], parentId: string | undefined) =>
  columns.filter((c) => (c.parentId ?? undefined) === parentId);

const enumOf = (column: Column) =>
  column.enumValues
    ? column.enumValues.split(",").map((v) => v.trim()).filter(Boolean)
    : undefined;

function scalarSchema(type: string | undefined): JsonSchemaNode {
  if (type === "Point") return structuredClone(POINT_SCHEMA);
  const bson = type ? BSON_TYPE[type] : undefined;
  return bson ? { bsonType: bson } : {};
}

function fieldSchema(columns: readonly Column[], column: Column): JsonSchemaNode {
  let schema: JsonSchemaNode;
  if (column.type === "Object") {
    schema = objectSchema(columns, column.id);
  } else if (column.type === "Array") {
    schema = { bsonType: "array" };
    if (column.itemType === "Object") schema.items = objectSchema(columns, column.id);
    else if (column.itemType && column.itemType !== "Mixed") schema.items = scalarSchema(column.itemType);
  } else {
    schema = scalarSchema(column.type);
  }
  const values = enumOf(column);
  if (values?.length) schema.enum = column.nullable ? [...values, null] : values;
  if (column.nullable && schema.bsonType && typeof schema.bsonType === "string") {
    schema.bsonType = [schema.bsonType, "null"];
  }
  if (column.comment) schema.description = column.comment;
  return schema;
}

function objectSchema(columns: readonly Column[], parentId: string | undefined): JsonSchemaNode {
  const fields = childrenOf(columns, parentId);
  const properties: Record<string, JsonSchemaNode> = {};
  const required: string[] = [];
  for (const field of fields) {
    properties[field.name] = fieldSchema(columns, field);
    if (!field.nullable || field.pk) required.push(field.name);
  }
  const schema: JsonSchemaNode = { bsonType: "object" };
  if (required.length) schema.required = required;
  schema.properties = properties;
  return schema;
}

/** The `$jsonSchema` of one collection. */
export function collectionJsonSchema(table: AppNode): JsonSchemaNode {
  const schema = objectSchema(table.data.columns ?? [], undefined);
  if (table.data.comment) schema.description = table.data.comment;
  return schema;
}

/** `{ "<collection>": { "$jsonSchema": … } }` for every collection. */
export function exportJsonSchemas(diagram: Diagram): string {
  const out: Record<string, { $jsonSchema: JsonSchemaNode }> = {};
  for (const table of tablesOf(diagram)) out[table.data.label] = { $jsonSchema: collectionJsonSchema(table) };
  return `${JSON.stringify(out, null, 2)}\n`;
}

const js = (value: unknown, indent = 0) =>
  JSON.stringify(value, null, 2).replace(/\n/g, `\n${" ".repeat(indent)}`);

/** Index specs of a collection: declared indexes plus unique fields without one. */
function indexSpecs(table: AppNode): { keys: Record<string, 1>; options: Record<string, unknown> }[] {
  const columns = table.data.columns ?? [];
  const specs: { keys: Record<string, 1>; options: Record<string, unknown> }[] = [];
  const covered = new Set<string>();
  for (const index of table.data.indices ?? []) {
    const keys: Record<string, 1> = {};
    for (const id of index.columns) {
      if (!columns.some((c) => c.id === id)) continue;
      keys[fieldPath(columns, id)] = 1;
    }
    if (Object.keys(keys).length === 0) continue;
    const unique = index.isUnique || index.type === "UNIQUE";
    if (index.columns.length === 1 && unique) covered.add(index.columns[0] ?? "");
    specs.push({ keys, options: { name: index.name, ...(unique ? { unique: true } : {}) } });
  }
  for (const column of columns) {
    if (!column.isUnique || column.pk || covered.has(column.id)) continue;
    const path = fieldPath(columns, column.id);
    specs.push({ keys: { [path]: 1 }, options: { name: `${table.data.label}_${path.replace(/\./g, "_")}_unique`, unique: true } });
  }
  return specs;
}

/** A `mongosh` script that creates every collection with its validator and indexes. */
export function exportMongosh(diagram: Diagram): string {
  const tables = tablesOf(diagram);
  const byId = new Map(tables.map((t) => [t.id, t]));
  const lines: string[] = [
    `// ${diagram.name}: MongoDB schema exported from ThothBlueprint.`,
    "// Run with: mongosh \"mongodb://localhost:27017/<database>\" --file <this file>",
    "// Review before running against data you care about: existing collections are left alone",
    "// and get their validator through collMod instead.",
    "",
    "function ensureCollection(name, options) {",
    "  if (db.getCollectionNames().includes(name)) {",
    "    db.runCommand({ collMod: name, validator: options.validator, validationLevel: options.validationLevel });",
    "  } else {",
    "    db.createCollection(name, options);",
    "  }",
    "}",
    "",
  ];
  for (const table of tables) {
    const name = table.data.label;
    lines.push(`// ---- ${name} ${"-".repeat(Math.max(0, 70 - name.length))}`);
    const refs = (table.data.columns ?? []).filter((c) => c.ref);
    for (const column of refs) {
      const target = column.ref ? byId.get(column.ref.tableId) : undefined;
      const targetField = target && column.ref ? fieldPath(target.data.columns, column.ref.columnId) : "?";
      lines.push(`// ${fieldPath(table.data.columns, column.id)} references ${target?.data.label ?? "(missing collection)"}.${targetField}`);
    }
    lines.push(
      `ensureCollection(${JSON.stringify(name)}, {`,
      `  validator: { $jsonSchema: ${js(collectionJsonSchema(table), 2)} },`,
      `  validationLevel: "moderate",`,
      `});`,
    );
    for (const spec of indexSpecs(table)) {
      lines.push(`db.getCollection(${JSON.stringify(name)}).createIndex(${JSON.stringify(spec.keys)}, ${JSON.stringify(spec.options)});`);
    }
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

// ---- Mongoose ----------------------------------------------------------------

const pascal = (text: string) =>
  text
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");

const singular = (word: string) => {
  if (/ies$/i.test(word)) return word.replace(/ies$/i, "y");
  if (/(ss|x|ch|sh)es$/i.test(word)) return word.replace(/es$/i, "");
  if (/s$/i.test(word) && !/ss$/i.test(word)) return word.slice(0, -1);
  return word;
};

/** users -> User, order_items -> OrderItem. */
export function modelName(collection: string): string {
  const parts = collection.replace(/[^A-Za-z0-9]+/g, " ").trim().split(/\s+/);
  const last = parts.pop() ?? collection;
  return pascal([...parts, singular(last)].join(" ")) || "Model";
}

const camel = (text: string) => {
  const p = pascal(text);
  return p.charAt(0).toLowerCase() + p.slice(1);
};

const MONGOOSE_TYPE: Record<string, string> = {
  ObjectId: "Schema.Types.ObjectId",
  UUID: "Schema.Types.UUID",
  String: "String",
  Int32: "Number",
  Int64: "Schema.Types.BigInt",
  Double: "Number",
  Decimal128: "Schema.Types.Decimal128",
  Boolean: "Boolean",
  Date: "Date",
  Timestamp: "Date",
  Binary: "Buffer",
  Mixed: "Schema.Types.Mixed",
};

const propKey = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));

function defaultLiteral(column: Column): string | null {
  const raw = column.defaultValue;
  if (raw === undefined || raw === null || raw === "") return null;
  const text = String(raw);
  if (["Int32", "Int64", "Double", "Decimal128"].includes(column.type) && !Number.isNaN(Number(text))) return text;
  if (column.type === "Boolean" && (text === "true" || text === "false")) return text;
  if (column.type === "Date" && /^now(\(\))?$/i.test(text)) return "Date.now";
  return JSON.stringify(text);
}

/** Mongoose models for every collection, in one TypeScript module. */
export function exportMongoose(diagram: Diagram): string {
  const tables = tablesOf(diagram);
  const byId = new Map(tables.map((t) => [t.id, t]));
  const out: string[] = [
    `// ${diagram.name}: Mongoose models exported from ThothBlueprint.`,
    "// Review before use: references to a field other than _id need a virtual populate.",
    'import { Schema, model } from "mongoose";',
    "",
    "const pointSchema = new Schema(",
    '  { type: { type: String, enum: ["Point"], required: true }, coordinates: { type: [Number], required: true } },',
    "  { _id: false },",
    ");",
    "",
  ];

  for (const table of tables) {
    const columns = table.data.columns ?? [];
    const subSchemas: string[] = [];
    const schemaVar = `${camel(modelName(table.data.label))}Schema`;

    const fieldDefinition = (column: Column, indent: number): string => {
      const pad = " ".repeat(indent);
      const opts: string[] = [];
      let type: string;
      if (column.type === "Object" || (column.type === "Array" && column.itemType === "Object")) {
        const subName = `${camel(modelName(table.data.label))}${pascal(fieldPath(columns, column.id))}Schema`;
        const hasOwnId = columns.some((c) => c.parentId === column.id && c.name === "_id");
        subSchemas.push(
          `const ${subName} = new Schema(\n  {\n${objectBody(column.id, 4)}\n  },\n  { _id: ${hasOwnId ? "true" : "false"} },\n);`,
        );
        type = column.type === "Array" ? `[${subName}]` : subName;
      } else if (column.type === "Point") {
        type = "pointSchema";
      } else if (column.type === "Array") {
        const item = column.itemType === "Point" ? "pointSchema" : MONGOOSE_TYPE[column.itemType ?? "Mixed"] ?? "Schema.Types.Mixed";
        type = `[${item}]`;
      } else {
        type = MONGOOSE_TYPE[column.type] ?? "Schema.Types.Mixed";
      }
      opts.push(`type: ${type}`);
      if (column.ref) {
        const target = byId.get(column.ref.tableId);
        if (target) {
          opts.push(`ref: ${JSON.stringify(modelName(target.data.label))}`);
          const key = primaryKeyColumn(target);
          if (key && key.id !== column.ref.columnId) {
            opts.push(`/* references ${target.data.label}.${fieldPath(target.data.columns, column.ref.columnId)}, not _id */`);
          }
        }
      }
      if (!column.nullable && column.type !== "Array") opts.push("required: true");
      if (column.isUnique) opts.push("unique: true");
      const values = enumOf(column);
      if (values?.length) opts.push(`enum: ${JSON.stringify(values)}`);
      const def = defaultLiteral(column);
      if (def) opts.push(`default: ${def}`);
      const comment = column.comment ? ` // ${column.comment.replace(/\s+/g, " ")}` : "";
      return `${pad}${propKey(column.name)}: { ${opts.join(", ")} },${comment}`;
    };

    const objectBody = (parentId: string | undefined, indent: number): string =>
      childrenOf(columns, parentId)
        // The default ObjectId _id needs no declaration.
        .filter((c) => !(parentId === undefined && c.name === "_id" && c.type === "ObjectId"))
        .map((c) => fieldDefinition(c, indent))
        .join("\n");

    const body = objectBody(undefined, 4);
    const indexes = indexSpecs(table).filter((spec) => Object.keys(spec.keys).length > 1 || !spec.options["unique"]);
    out.push(`// ---- ${table.data.label}`);
    out.push(...subSchemas);
    out.push(
      `const ${schemaVar} = new Schema(`,
      "  {",
      body,
      "  },",
      `  { collection: ${JSON.stringify(table.data.label)} },`,
      ");",
    );
    for (const spec of indexes) out.push(`${schemaVar}.index(${JSON.stringify(spec.keys)}, ${JSON.stringify(spec.options)});`);
    out.push(`export const ${modelName(table.data.label)} = model(${JSON.stringify(modelName(table.data.label))}, ${schemaVar});`, "");
  }
  return `${out.join("\n")}\n`;
}
