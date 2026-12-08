import { toCamelCase, toPascalCase, uniqueName } from "../core/naming";
import { requireDocSchema, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { type GeneratedFile } from "../core/types";
import { backRelationName, embeddedTypes, refTarget } from "./common";
import { docReadmeFile } from "./readme";
import { type DocCollection, type DocField, type DocSchema, isEmbedded } from "./schema";

const IDENT = /^[A-Za-z][A-Za-z0-9_]*$/;
const PRISMA_RESERVED = new Set(["model", "enum", "type", "generator", "datasource", "true", "false", "null"]);

/** A Prisma field name for a document field, plus @map when the stored name differs. */
function prismaName(name: string, used: Set<string>): { name: string; map?: string | undefined } {
  let base = name.replace(/[^A-Za-z0-9_]/g, "_").replace(/^_+/, "");
  if (!/^[A-Za-z]/.test(base)) base = `f${base}`;
  if (PRISMA_RESERVED.has(base.toLowerCase())) base = `${base}_`;
  const unique = uniqueName(base || "field", used);
  return unique === name && IDENT.test(name) ? { name: unique } : { name: unique, map: name };
}

interface Line {
  name: string;
  type: string;
  attrs: string[];
  comment?: string | undefined;
}

function render(lines: readonly Line[], indent = "  "): string[] {
  const nameWidth = Math.max(0, ...lines.map((l) => l.name.length));
  const typeWidth = Math.max(0, ...lines.map((l) => l.type.length));
  return lines.map((l) => {
    const text = `${indent}${l.name.padEnd(nameWidth)} ${l.attrs.length ? l.type.padEnd(typeWidth) : l.type} ${l.attrs.join(" ")}`.trimEnd();
    return l.comment ? `${text} // ${l.comment}` : text;
  });
}

const isValidEnum = (values: readonly string[]) => values.length > 0 && values.every((v) => IDENT.test(v));

interface State {
  schema: DocSchema;
  embedded: ReturnType<typeof embeddedTypes>;
  enums: string[];
  usedTypeNames: Set<string>;
  usesPoint: boolean;
  notes: Set<string>;
  /** Extra lines (back relations, id arrays) to add to a model, by collection id. */
  extra: Map<string, Line[]>;
  /** Prisma field names in use per collection id. */
  names: Map<string, Set<string>>;
  /** Prisma name of each document field, by field id. */
  fieldNames: Map<string, string>;
}

/** Prisma scalar type and attributes for a value type. */
function scalar(state: State, type: DocField["type"] | undefined): { type: string; attrs: string[]; comment?: string } {
  switch (type) {
    case "string":
      return { type: "String", attrs: [] };
    case "int":
      return { type: "Int", attrs: [] };
    case "long":
      return { type: "BigInt", attrs: [] };
    case "double":
      return { type: "Float", attrs: [] };
    case "decimal":
      state.notes.add("Decimal128 fields are `Float`: Prisma has no Decimal type on MongoDB. Store money as integer cents if precision matters.");
      return { type: "Float", attrs: [], comment: "Decimal128 in the diagram" };
    case "bool":
      return { type: "Boolean", attrs: [] };
    case "date":
    case "timestamp":
      return { type: "DateTime", attrs: [] };
    case "objectId":
      return { type: "String", attrs: ["@db.ObjectId"] };
    case "uuid":
      return { type: "String", attrs: [], comment: "UUID" };
    case "binary":
      return { type: "Bytes", attrs: [] };
    case "geo":
      state.usesPoint = true;
      return { type: "GeoJsonPoint", attrs: [] };
    default:
      return { type: "Json", attrs: [] };
  }
}

/** Type of a field's value, including composite types and enums. */
function fieldType(state: State, owner: DocCollection, field: DocField, inComposite: boolean): { type: string; attrs: string[]; comment?: string | undefined } {
  if (field.type === "array") {
    if (isEmbedded(field)) return { type: `${state.embedded.byFieldId.get(field.id)?.name ?? "Json"}[]`, attrs: [] };
    if (field.itemType === "object" || field.itemType === "any") return { type: "Json[]", attrs: [] };
    const item = scalar(state, field.itemType);
    return { ...item, type: `${item.type}[]` };
  }
  if (isEmbedded(field)) {
    const name = state.embedded.byFieldId.get(field.id)?.name ?? "Json";
    return { type: field.required ? name : `${name}?`, attrs: [] };
  }
  let base = scalar(state, field.type);
  if (field.type === "string" && isValidEnum(field.enumValues) && !inComposite) {
    const enumName = uniqueName(`${owner.modelName}${toPascalCase(field.name) || "Value"}`, state.usedTypeNames);
    state.enums.push([`enum ${enumName} {`, ...field.enumValues.map((v) => `  ${v}`), "}"].join("\n"));
    base = { type: enumName, attrs: [] };
  } else if (field.enumValues.length) {
    base = { ...base, comment: [base.comment, `one of: ${field.enumValues.join(", ")}`].filter(Boolean).join("; ") };
  }
  return { ...base, type: field.required ? base.type : `${base.type}?` };
}

function defaultAttr(field: DocField, type: string): string | null {
  if (!field.default || type.endsWith("[]")) return null;
  const { value } = field.default;
  if (typeof value === "string") return /^[A-Z]/.test(type) && !["String", "String?"].includes(type) && IDENT.test(value) ? `@default(${value})` : `@default(${JSON.stringify(value)})`;
  return `@default(${String(value)})`;
}

/** Key line for a model: `id String @id @default(auto()) @map("_id") @db.ObjectId`. */
function keyLine(collection: DocCollection, keyName: string): Line {
  switch (collection.key.type) {
    case "uuid":
      return { name: keyName, type: "String", attrs: ["@id", "@default(uuid())", `@map("${collection.key.name}")`] };
    case "string":
      return { name: keyName, type: "String", attrs: ["@id", `@map("${collection.key.name}")`] };
    case "int":
    case "long":
      return { name: keyName, type: "Int", attrs: ["@id", `@map("${collection.key.name}")`] };
    default:
      return { name: keyName, type: "String", attrs: ["@id", "@default(auto())", `@map("${collection.key.name}")`, "@db.ObjectId"] };
  }
}

/** Scalar type of a collection's key when stored in another document. */
function keyRefType(target: DocCollection): { type: string; attrs: string[] } {
  if (target.key.type === "int" || target.key.type === "long") return { type: "Int", attrs: [] };
  if (target.key.type === "objectId") return { type: "String", attrs: ["@db.ObjectId"] };
  return { type: "String", attrs: [] };
}

function compositeType(state: State, owner: DocCollection, name: string, fields: readonly DocField[]): string {
  const used = new Set<string>();
  const lines: Line[] = fields.map((field) => {
    const n = prismaName(field.name, used);
    const t = fieldType(state, owner, field, true);
    const target = refTarget(state.schema, field);
    const attrs = [...t.attrs, ...(n.map ? [`@map(${JSON.stringify(n.map)})`] : [])];
    const comment = [t.comment, target ? `references ${target.name}.${field.ref?.field}` : undefined].filter(Boolean).join("; ");
    return { name: n.name, type: t.type, attrs, comment: comment || undefined };
  });
  return [`type ${name} {`, ...render(lines), "}"].join("\n");
}

function relationLines(state: State, collection: DocCollection, used: Set<string>, fieldNames: Map<string, string>): Line[] {
  const lines: Line[] = [];
  for (const field of collection.fields) {
    const target = refTarget(state.schema, field);
    if (!target || !field.ref) continue;
    const relation = `${collection.modelName}_${fieldNames.get(field.id) ?? field.name}`;
    const self = target.id === collection.id;
    const actions = self ? ["onDelete: NoAction", "onUpdate: NoAction"] : [];
    const targetUsed = state.names.get(target.id) ?? new Set<string>();
    state.names.set(target.id, targetUsed);
    const targetExtra = state.extra.get(target.id) ?? [];
    state.extra.set(target.id, targetExtra);
    const scalarName = fieldNames.get(field.id) ?? field.name;

    if (field.ref.many) {
      if (!field.ref.isKey) continue;
      const name = uniqueName(toCamelCase(field.name.replace(/(_ids|Ids|IDs)$/, "s")) || `${scalarName}Docs`, used);
      lines.push({ name, type: `${target.modelName}[]`, attrs: [`@relation("${relation}", fields: [${scalarName}], references: [id]${actions.length ? `, ${actions.join(", ")}` : ""})`] });
      // MongoDB many-to-many in Prisma keeps an id array on both sides.
      const backIds = uniqueName(`${toCamelCase(collection.modelName)}Ids`, self ? used : targetUsed);
      const backList = uniqueName(backRelationName(collection, self ? used : targetUsed), self ? used : targetUsed);
      const keyType = keyRefType(collection);
      const extraLines: Line[] = [
        { name: backIds, type: `${keyType.type}[]`, attrs: keyType.attrs, comment: "added for Prisma's many-to-many pattern" },
        { name: backList, type: `${collection.modelName}[]`, attrs: [`@relation("${relation}", fields: [${backIds}], references: [id]${actions.length ? `, ${actions.join(", ")}` : ""})`] },
      ];
      (self ? lines : targetExtra).push(...extraLines);
      state.notes.add("Many-to-many references get an id array on the referenced model too (Prisma's MongoDB many-to-many pattern); keep both arrays in sync in your code.");
      continue;
    }

    const references = field.ref.isKey ? "id" : targetTopLevelUnique(state, target, field.ref.field);
    if (!references) {
      state.notes.add(`${collection.name}.${field.path} references ${target.name}.${field.ref.field}, which isn't a unique top-level field, so it was generated without a relation.`);
      continue;
    }
    const base = toCamelCase(field.name.replace(/(_id|Id|ID)$/, "")) || `${scalarName}Doc`;
    const name = uniqueName(base === scalarName ? `${base}Doc` : base, used);
    lines.push({
      name,
      type: field.required ? target.modelName : `${target.modelName}?`,
      attrs: [`@relation("${relation}", fields: [${scalarName}], references: [${references}]${actions.length ? `, ${actions.join(", ")}` : ""})`],
    });
    const backUsed = self ? used : targetUsed;
    // posts for the first reference from a collection, postsByEditorEmail for the next ones.
    let backName = self ? `${base}Of` : backRelationName(collection, new Set());
    if (backUsed.has(backName)) backName = `${backName}By${toPascalCase(scalarName)}`;
    const back = { name: uniqueName(backName, backUsed), type: `${collection.modelName}[]`, attrs: [`@relation("${relation}")`] };
    (self ? lines : targetExtra).push(back);
  }
  return lines;
}

/** Prisma field name of a unique top-level field of `target`, or null. */
function targetTopLevelUnique(state: State, target: DocCollection, path: string): string | null {
  const field = target.fields.find((f) => f.path === path);
  if (!field) return null;
  const indexed = target.indexes.some((i) => i.unique && i.keys.length === 1 && i.keys[0]?.path === path);
  if (!field.unique && !indexed) return null;
  return state.fieldNames.get(field.id) ?? field.name;
}

function modelBlock(state: State, collection: DocCollection): { head: Line[]; relations: Line[] } {
  const used = state.names.get(collection.id) ?? new Set<string>();
  state.names.set(collection.id, used);
  const keyName = uniqueName("id", used);
  const head: Line[] = [keyLine(collection, keyName)];
  for (const field of collection.fields) {
    const n = prismaName(field.name, used);
    state.fieldNames.set(field.id, n.name);
    const target = refTarget(state.schema, field);
    let t = fieldType(state, collection, field, false);
    if (target && field.ref?.isKey) {
      // The id field of a relation takes the referenced key's type.
      const keyType = keyRefType(target);
      t = { type: field.ref.many ? `${keyType.type}[]` : field.required ? keyType.type : `${keyType.type}?`, attrs: keyType.attrs };
    }
    const attrs = [...t.attrs];
    if (field.unique && !field.type.startsWith("array")) attrs.push("@unique");
    const def = defaultAttr(field, t.type);
    if (def) attrs.push(def);
    if (n.map) attrs.push(`@map(${JSON.stringify(n.map)})`);
    head.push({ name: n.name, type: t.type, attrs, comment: [t.comment, field.comment].filter(Boolean).join("; ") || undefined });
  }
  return { head, relations: [] };
}

function indexLines(state: State, collection: DocCollection, keyName: string): string[] {
  const pathName = (path: string) => {
    if (path === collection.key.name) return keyName;
    const [first, ...rest] = path.split(".");
    const top = collection.fields.find((f) => f.name === first);
    const topName = top ? state.fieldNames.get(top.id) ?? first : first;
    return [topName, ...rest].join(".");
  };
  return collection.indexes.map((index) => {
    const keys = index.keys.map((k) => (k.order === -1 ? `${pathName(k.path)}(sort: Desc)` : pathName(k.path))).join(", ");
    return `  @@${index.unique ? "unique" : "index"}([${keys}], map: ${JSON.stringify(index.name)})`;
  });
}

function generate(ctx: CodegenContext): GeneratedFile[] {
  const schema = requireDocSchema(ctx);
  const state: State = {
    schema,
    embedded: embeddedTypes(schema),
    enums: [],
    usedTypeNames: new Set([...schema.collections.map((c) => c.modelName), "GeoJsonPoint"]),
    usesPoint: false,
    notes: new Set(),
    extra: new Map(),
    names: new Map(),
    fieldNames: new Map(),
  };
  for (const type of state.embedded.byFieldId.values()) state.usedTypeNames.add(type.name);

  // Pass 1: scalar fields of every model (so relations can resolve field names).
  const blocks = new Map(schema.collections.map((c) => [c.id, modelBlock(state, c)]));
  // Pass 2: relations, which also add back sides to referenced models.
  for (const collection of schema.collections) {
    const block = blocks.get(collection.id);
    if (block) block.relations = relationLines(state, collection, state.names.get(collection.id) ?? new Set(), state.fieldNames);
  }

  const models = schema.collections.map((collection) => {
    const block = blocks.get(collection.id)!;
    const keyName = block.head[0]?.name ?? "id";
    const lines = [...block.head, ...block.relations, ...(state.extra.get(collection.id) ?? [])];
    return [
      ...(collection.comment ? [`/// ${collection.comment.replace(/\n/g, " ")}`] : []),
      `model ${collection.modelName} {`,
      ...render(lines),
      "",
      ...indexLines(state, collection, keyName),
      `  @@map(${JSON.stringify(collection.name)})`,
      "}",
    ].join("\n");
  });

  const composites: string[] = [];
  for (const collection of schema.collections) {
    for (const type of state.embedded.ofCollection.get(collection.id) ?? []) {
      composites.push(compositeType(state, collection, type.name, type.field.children));
    }
  }
  if (state.usesPoint) composites.push("/// GeoJSON Point: coordinates are [longitude, latitude].\ntype GeoJsonPoint {\n  type        String\n  coordinates Float[]\n}");

  const content = [
    `// ${schema.name}: Prisma schema for MongoDB. Generated by ThothBlueprint.`,
    "",
    "generator client {",
    '  provider = "prisma-client-js"',
    "}",
    "",
    "datasource db {",
    '  provider = "mongodb"',
    '  url      = env("DATABASE_URL")',
    "}",
    "",
    models.join("\n\n"),
    ...(composites.length ? ["", composites.join("\n\n")] : []),
    ...(state.enums.length ? ["", state.enums.join("\n\n")] : []),
    "",
  ].join("\n");

  return [
    { path: "prisma/schema.prisma", content },
    docReadmeFile(prismaTarget, ctx, {
      steps: [
        "Install Prisma: `npm install prisma @prisma/client`.",
        "Copy `prisma/schema.prisma` into your project and set `DATABASE_URL` to a MongoDB replica set connection string (Prisma needs transactions).",
        "Run `npx prisma validate`, then `npx prisma db push` to create the collections and indexes, and `npx prisma generate` for the client.",
      ],
      notes: [
        "Relations are named after the field that holds the id, and every relation has its back side on the referenced model, as Prisma requires.",
        "Embedded objects are composite types; references inside them are plain id fields (Prisma relations can't start in a composite type).",
        ...state.notes,
      ],
    }),
  ];
}

export const prismaTarget: CodegenTarget = {
  id: "prisma-mongodb",
  title: "Prisma (MongoDB)",
  language: "typescript",
  kind: "document",
  summary: "A schema.prisma with models, composite types, relations and indexes.",
  docsUrl: "https://www.prisma.io/docs/orm/overview/databases/mongodb",
  supportedDbTypes: ["mongodb"],
  produces: { models: true, migrations: false },
  options: [tableNamingOption("preserve")],
  generate,
};
