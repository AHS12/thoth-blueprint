import { toCamelCase } from "../core/naming";
import { optionString, requireDocSchema, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { type GeneratedFile } from "../core/types";
import { embeddedTypes, refTarget } from "./common";
import { docReadmeFile } from "./readme";
import { type DocCollection, type DocField, type DocSchema, type DocType, isEmbedded } from "./schema";

const SCALAR: Partial<Record<DocType, string>> = {
  string: "String",
  int: "Number",
  long: "Number",
  double: "Number",
  decimal: "Schema.Types.Decimal128",
  bool: "Boolean",
  date: "Date",
  timestamp: "Date",
  objectId: "Schema.Types.ObjectId",
  uuid: "Schema.Types.UUID",
  binary: "Buffer",
  any: "Schema.Types.Mixed",
  object: "Schema.Types.Mixed",
};

const key = (name: string) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name));

function literal(value: string | number | boolean): string {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

interface Ctx {
  schema: DocSchema;
  ts: boolean;
  subSchemas: Map<string, string>;
  /** Sub-schema declarations, children before parents. */
  declarations: string[];
  virtuals: string[];
  usesPoint: boolean;
}

/** Mongoose type expression for a scalar or embedded value. */
function valueType(ctx: Ctx, field: DocField, type: DocType | undefined): string {
  if (type === "geo") {
    ctx.usesPoint = true;
    return "pointSchema";
  }
  if (type === "object" && isEmbedded(field)) return ctx.subSchemas.get(field.id) ?? "Schema.Types.Mixed";
  return (type && SCALAR[type]) ?? "Schema.Types.Mixed";
}

function fieldDefinition(ctx: Ctx, owner: DocCollection, field: DocField): string {
  const parts: string[] = [];
  const target = refTarget(ctx.schema, field);
  if (field.type === "array") {
    const itemType = field.itemType === "object" && isEmbedded(field) ? ctx.subSchemas.get(field.id) ?? "Schema.Types.Mixed" : valueType(ctx, field, field.itemType);
    const item = [`type: ${itemType}`];
    if (target && field.ref?.isKey) item.push(`ref: ${JSON.stringify(target.modelName)}`);
    return `[{ ${item.join(", ")} }]`;
  }
  parts.push(`type: ${valueType(ctx, field, field.type)}`);
  if (field.required) parts.push("required: true");
  if (field.unique) parts.push("unique: true");
  if (field.enumValues.length) parts.push(`enum: [${field.enumValues.map((v) => JSON.stringify(v)).join(", ")}]`);
  if (field.default) parts.push(`default: ${literal(field.default.value)}`);
  if (target && field.ref?.isKey) parts.push(`ref: ${JSON.stringify(target.modelName)}`);
  if (target && field.ref && !field.ref.isKey) {
    // A reference to a unique field other than _id: populate it through a virtual.
    const virtualName = `${toCamelCase(field.path.replace(/\./g, "_"))}Doc`;
    ctx.virtuals.push(
      `${toCamelCase(owner.modelName)}Schema.virtual(${JSON.stringify(virtualName)}, { ref: ${JSON.stringify(target.modelName)}, localField: ${JSON.stringify(field.path)}, foreignField: ${JSON.stringify(field.ref.field)}, justOne: true });`,
    );
  }
  return parts.length === 1 ? parts[0]!.replace(/^type: /, "") : `{ ${parts.join(", ")} }`;
}

function fieldsBlock(ctx: Ctx, owner: DocCollection, fields: readonly DocField[], indentText: string): string {
  return fields
    .map((field) => {
      const comment = field.comment ? `${indentText}// ${field.comment.replace(/\n/g, " ")}\n` : "";
      return `${comment}${indentText}${key(field.name)}: ${fieldDefinition(ctx, owner, field)},`;
    })
    .join("\n");
}

function declareSubSchemas(ctx: Ctx, owner: DocCollection, fields: readonly DocField[]): void {
  for (const field of fields) {
    if (!isEmbedded(field)) continue;
    declareSubSchemas(ctx, owner, field.children);
    const name = ctx.subSchemas.get(field.id);
    if (!name) continue;
    // Embedded documents get no _id unless the diagram gives them one.
    const ownId = field.children.some((c) => c.name === "_id");
    ctx.declarations.push(
      `const ${name} = new Schema(\n  {\n${fieldsBlock(ctx, owner, field.children.filter((c) => c.name !== "_id" || !ownId), "    ")}\n  },\n  { _id: ${ownId ? "true" : "false"} },\n);`,
    );
  }
}

function keyDefinition(collection: DocCollection): string | null {
  switch (collection.key.type) {
    case "uuid":
      return "_id: { type: Schema.Types.UUID, default: () => crypto.randomUUID() },";
    case "string":
      return "_id: { type: String, required: true },";
    case "long":
    case "int":
      return "_id: { type: Number, required: true },";
    default:
      return null; // ObjectId: Mongoose's default.
  }
}

function modelFile(schema: DocSchema, collection: DocCollection, ts: boolean, subNames: Map<string, string>): GeneratedFile {
  const ctx: Ctx = { schema, ts, subSchemas: subNames, declarations: [], virtuals: [], usesPoint: false };
  const schemaVar = `${toCamelCase(collection.modelName)}Schema`;
  declareSubSchemas(ctx, collection, collection.fields);
  const keyLine = keyDefinition(collection);
  const body = fieldsBlock(ctx, collection, collection.fields, "    ");
  const indexes = collection.indexes.map((index) => {
    const keys = index.keys.map((k) => `${key(k.path)}: ${k.order}`).join(", ");
    const opts = [`name: ${JSON.stringify(index.name)}`, ...(index.unique ? ["unique: true"] : [])];
    return `${schemaVar}.index({ ${keys} }, { ${opts.join(", ")} });`;
  });
  const imports = ts
    ? `import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";`
    : `import { Schema, model, models } from "mongoose";`;
  const point = ctx.usesPoint
    ? `// GeoJSON Point: { type: "Point", coordinates: [longitude, latitude] }\nconst pointSchema = new Schema(\n  {\n    type: { type: String, enum: ["Point"], required: true },\n    coordinates: { type: [Number], required: true },\n  },\n  { _id: false },\n);\n`
    : "";
  const header = [
    `// ${collection.modelName}: the "${collection.name}" collection.`,
    ...(collection.comment ? [`// ${collection.comment.replace(/\n/g, " ")}`] : []),
  ].join("\n");
  const exportLines = ts
    ? [
        `export type ${collection.modelName} = InferSchemaType<typeof ${schemaVar}>;`,
        `export const ${collection.modelName}Model: Model<${collection.modelName}> =`,
        `  (models[${JSON.stringify(collection.modelName)}] as Model<${collection.modelName}> | undefined) ?? model<${collection.modelName}>(${JSON.stringify(collection.modelName)}, ${schemaVar});`,
      ]
    : [
        `export const ${collection.modelName}Model =`,
        `  models[${JSON.stringify(collection.modelName)}] ?? model(${JSON.stringify(collection.modelName)}, ${schemaVar});`,
      ];
  const content = [
    header,
    imports,
    "",
    point + ctx.declarations.join("\n\n"),
    "",
    `export const ${schemaVar} = new Schema(`,
    "  {",
    ...(keyLine ? [`    ${keyLine}`] : []),
    body,
    "  },",
    `  { collection: ${JSON.stringify(collection.name)} },`,
    ");",
    ...(indexes.length ? ["", ...indexes] : []),
    ...(ctx.virtuals.length ? ["", ...ctx.virtuals] : []),
    "",
    ...exportLines,
    "",
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
  return { path: `src/models/${collection.modelName}.${ts ? "ts" : "js"}`, content };
}

function generate(ctx: CodegenContext): GeneratedFile[] {
  const schema = requireDocSchema(ctx);
  const ts = optionString(ctx, "language", "ts") === "ts";
  const ext = ts ? "ts" : "js";
  const embedded = embeddedTypes(schema);
  const subNames = new Map<string, string>();
  for (const [fieldId, type] of embedded.byFieldId) subNames.set(fieldId, `${toCamelCase(type.name)}Schema`);

  const files: GeneratedFile[] = [];
  if (ctx.options.models) {
    schema.collections.forEach((collection, i) => {
      ctx.progress?.("Writing models", i + 1, schema.collections.length);
      files.push(modelFile(schema, collection, ts, subNames));
    });
    const index = schema.collections.map((c) => `export * from "./${c.modelName}${ts ? "" : ".js"}";`).join("\n");
    files.push({ path: `src/models/index.${ext}`, content: `${index}\n` });
  }
  if (ctx.options.migrations) {
    const importPath = (c: DocCollection) => `./models/${c.modelName}${ts ? "" : ".js"}`;
    files.push({
      path: `src/ensureIndexes.${ext}`,
      content: [
        ...schema.collections.map((c) => `import { ${c.modelName}Model } from "${importPath(c)}";`),
        "",
        "/** Creates the collections and brings their indexes in line with the schemas (drops indexes not declared). */",
        `export async function ensureIndexes()${ts ? ": Promise<void>" : ""} {`,
        ...schema.collections.flatMap((c) => [`  await ${c.modelName}Model.createCollection();`, `  await ${c.modelName}Model.syncIndexes();`]),
        "}",
        "",
      ].join("\n"),
    });
  }
  files.push(
    docReadmeFile(mongooseTarget, ctx, {
      steps: [
        "Install Mongoose 8: `npm install mongoose`.",
        `Copy \`src/models\` into your project and import the models from \`src/models/index.${ext}\`.`,
        ...(ctx.options.migrations ? [`Call \`ensureIndexes()\` from \`src/ensureIndexes.${ext}\` once after \`mongoose.connect()\`, for example in a deploy script.`] : []),
      ],
      notes: [
        "Embedded documents are sub-schemas without their own `_id` unless the diagram gives them one.",
        "References to a field other than `_id` are populated through a virtual (`localField` / `foreignField`).",
        "`Int64` fields are plain `Number`s; switch them to `Schema.Types.BigInt` if values exceed 2^53.",
      ],
    }),
  );
  return files;
}

export const mongooseTarget: CodegenTarget = {
  id: "mongoose",
  title: "Mongoose",
  language: "typescript",
  kind: "document",
  summary: "Schemas, sub-schemas and models with refs and indexes (TypeScript or JavaScript).",
  docsUrl: "https://mongoosejs.com/docs/guide.html",
  supportedDbTypes: ["mongodb"],
  produces: { models: true, migrations: true },
  options: [
    {
      key: "language",
      label: "Language",
      type: "select",
      default: "ts",
      choices: [
        { value: "ts", label: "TypeScript" },
        { value: "js", label: "JavaScript (ESM)" },
      ],
    },
    tableNamingOption("preserve"),
  ],
  generate,
};
