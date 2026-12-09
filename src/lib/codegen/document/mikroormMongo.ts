import { toCamelCase, TS_RESERVED, uniqueName } from "../core/naming";
import { requireDocSchema, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { type GeneratedFile } from "../core/types";
import { embeddedTypes, incomingReferences, refTarget } from "./common";
import { docReadmeFile } from "./readme";
import { type DocCollection, type DocField, type DocType, isEmbedded } from "./schema";

/** MikroORM `type` and TypeScript type per field type. */
const TYPES: Partial<Record<DocType, [string, string]>> = {
  string: ["string", "string"],
  int: ["number", "number"],
  long: ["number", "number"],
  double: ["number", "number"],
  decimal: ["string", "string"],
  bool: ["boolean", "boolean"],
  date: ["Date", "Date"],
  timestamp: ["Date", "Date"],
  objectId: ["ObjectId", "ObjectId"],
  uuid: ["string", "string"],
  binary: ["Buffer", "Buffer"],
  geo: ["json", "{ type: \"Point\"; coordinates: [number, number] }"],
  object: ["json", "Record<string, unknown>"],
  any: ["json", "unknown"],
};

function propName(name: string, used: Set<string>): string {
  let base = toCamelCase(name) || "field";
  if (/^[0-9]/.test(base)) base = `f${base}`;
  if (TS_RESERVED.has(base)) base = `${base}_`;
  return uniqueName(base, used);
}

const opts = (entries: Array<[string, string | undefined | false]>) => {
  const parts = entries.filter((e): e is [string, string] => !!e[1]).map(([k, v]) => `${k}: ${v}`);
  return parts.length ? `{ ${parts.join(", ")} }` : "";
};

interface FileState {
  decorators: Set<string>;
  usesObjectId: boolean;
  imports: Set<string>;
}

function generate(ctx: CodegenContext): GeneratedFile[] {
  const schema = requireDocSchema(ctx);
  const embedded = embeddedTypes(schema, TS_RESERVED);
  const incoming = incomingReferences(schema);
  const relationProps = new Map<string, string>();
  const notes = new Set<string>();
  const files: GeneratedFile[] = [];

  const fieldLines = (state: FileState, owner: DocCollection, fields: readonly DocField[], used: Set<string>, inEmbeddable: boolean): string[] => {
    const out: string[] = [];
    for (const field of fields) {
      const target = refTarget(schema, field);
      const fieldName = (prop: string) => (prop === field.name ? undefined : JSON.stringify(field.name));
      if (target && field.ref?.isKey && !inEmbeddable) {
        const stem = field.name.replace(/(_ids|Ids|IDs)$/, "s").replace(/(_id|Id|ID)$/, "");
        const prop = propName(stem && stem !== field.name ? stem : `${field.name}Ref`, used);
        relationProps.set(field.id, prop);
        if (target.id !== owner.id) state.imports.add(target.modelName);
        if (field.ref.many) {
          state.decorators.add("ManyToMany").add("Collection");
          out.push(`  @ManyToMany(() => ${target.modelName}, undefined, ${opts([["owner", "true"], ["fieldName", JSON.stringify(field.name)]])})`, `  ${prop} = new Collection<${target.modelName}>(this);`);
        } else {
          state.decorators.add("ManyToOne");
          out.push(
            `  @ManyToOne(() => ${target.modelName}, ${opts([["fieldName", JSON.stringify(field.name)], ["nullable", !field.required && "true"]])})`,
            `  ${prop}${field.required ? "!" : "?"}: ${target.modelName};`,
          );
        }
        out.push("");
        continue;
      }
      const prop = propName(field.name, used);
      if (isEmbedded(field)) {
        const type = embedded.byFieldId.get(field.id)?.name ?? "unknown";
        state.decorators.add("Embedded");
        if (field.type === "array") {
          out.push(`  @Embedded(() => ${type}, ${opts([["array", "true"], ["fieldName", fieldName(prop)]])})`, `  ${prop}: ${type}[] = [];`, "");
        } else {
          out.push(
            `  @Embedded(() => ${type}, ${opts([["object", "true"], ["nullable", !field.required && "true"], ["fieldName", fieldName(prop)]])})`,
            `  ${prop}${field.required ? "!" : "?"}: ${type};`,
            "",
          );
        }
        continue;
      }
      if (target && field.ref) {
        notes.add(
          inEmbeddable
            ? `${owner.name}.${field.path} references ${target.name}, but relations can't start inside an embeddable: it's a plain id property.`
            : `${owner.name}.${field.path} references ${target.name}.${field.ref.field} (not its key), so it's a plain property.`,
        );
      }
      if (field.enumValues.length) {
        state.decorators.add("Enum");
        const union = field.enumValues.map((v) => JSON.stringify(v)).join(" | ");
        const def = field.default?.kind === "string" ? ` = ${JSON.stringify(field.default.value)}` : "";
        out.push(
          `  @Enum(${opts([["items", `[${field.enumValues.map((v) => JSON.stringify(v)).join(", ")}]`], ["nullable", !field.required && "true"], ["fieldName", fieldName(prop)]])})`,
          `  ${prop}${def ? "" : field.required ? "!" : "?"}: ${union}${def};`,
          "",
        );
        continue;
      }
      state.decorators.add("Property");
      let ormType: string;
      let tsType: string;
      if (field.type === "array") {
        const item = TYPES[field.itemType ?? "any"] ?? ["json", "unknown"];
        if (field.itemType === "objectId") state.usesObjectId = true;
        ormType = "json";
        tsType = `${item[1]}[]`;
      } else {
        [ormType, tsType] = TYPES[field.type] ?? ["json", "unknown"];
        if (field.type === "objectId") state.usesObjectId = true;
      }
      if (field.type === "decimal") notes.add("Decimal128 fields are mapped as strings; add a custom type if you need Decimal128 values in the database.");
      const def = field.default && field.type !== "array" ? ` = ${field.default.kind === "string" ? JSON.stringify(field.default.value) : String(field.default.value)}` : field.type === "array" ? " = []" : "";
      const typeArg = ormType === "ObjectId" ? "\"ObjectId\"" : JSON.stringify(ormType);
      out.push(
        ...(field.comment ? [`  /** ${field.comment.replace(/\*\//g, "* /")} */`] : []),
        `  @Property(${opts([["type", typeArg], ["nullable", !field.required && "true"], ["unique", field.unique && !inEmbeddable && "true"], ["fieldName", fieldName(prop)]])})`,
        `  ${prop}${def ? "" : field.required ? "!" : "?"}: ${tsType}${def};`,
        "",
      );
    }
    return out;
  };

  const header = (state: FileState, selfName: string) => {
    const imports = [`import { ${[...state.decorators].sort().join(", ")} } from "@mikro-orm/core";`];
    if (state.usesObjectId) imports.push('import { ObjectId } from "@mikro-orm/mongodb";');
    for (const name of [...state.imports].sort()) if (name !== selfName) imports.push(`import { ${name} } from "./${name}";`);
    return imports.join("\n");
  };

  if (ctx.options.models) {
    schema.collections.forEach((collection, i) => {
      ctx.progress?.("Writing entities", i + 1, schema.collections.length);
      const state: FileState = { decorators: new Set(["Entity", "PrimaryKey"]), usesObjectId: false, imports: new Set() };
      const used = new Set<string>(["_id", "id"]);
      const keyLines: string[] = [];
      if (collection.key.type === "objectId") {
        state.usesObjectId = true;
        state.decorators.add("SerializedPrimaryKey");
        keyLines.push("  @PrimaryKey()", "  _id!: ObjectId;", "", "  @SerializedPrimaryKey()", "  id!: string;", "");
      } else {
        const t = collection.key.type === "int" || collection.key.type === "long" ? "number" : "string";
        keyLines.push(`  @PrimaryKey({ type: ${JSON.stringify(t)} })`, `  _id!: ${t};`, "");
      }
      const body = fieldLines(state, collection, collection.fields, used, false);
      // The other side of references pointing here.
      for (const { from, field } of incoming.get(collection.id) ?? []) {
        const owning = relationProps.get(field.id);
        if (!owning || !field.ref?.isKey) continue;
        const prop = propName(from.id === collection.id ? `${owning}Of` : from.name, used);
        if (from.id !== collection.id) state.imports.add(from.modelName);
        const param = toCamelCase(from.modelName) || "item";
        state.decorators.add("Collection");
        if (field.ref.many) {
          state.decorators.add("ManyToMany");
          body.push(`  @ManyToMany(() => ${from.modelName}, (${param}) => ${param}.${owning})`, `  ${prop} = new Collection<${from.modelName}>(this);`, "");
        } else {
          state.decorators.add("OneToMany");
          body.push(`  @OneToMany(() => ${from.modelName}, (${param}) => ${param}.${owning})`, `  ${prop} = new Collection<${from.modelName}>(this);`, "");
        }
      }
      const classDecorators = [`@Entity({ collection: ${JSON.stringify(collection.name)} })`];
      for (const index of collection.indexes) {
        const keys = index.keys.map((k) => `${JSON.stringify(k.path)}: ${k.order}`).join(", ");
        const decorator = index.unique ? "Unique" : "Index";
        state.decorators.add(decorator);
        classDecorators.push(`@${decorator}({ name: ${JSON.stringify(index.name)}, options: { ${keys} } })`);
      }
      const embeddables = (embedded.ofCollection.get(collection.id) ?? []).map((type) => {
        state.decorators.add("Embeddable");
        const lines = fieldLines(state, collection, type.field.children, new Set(), true);
        return [`/** Embedded in ${collection.name}.${type.field.path}. */`, "@Embeddable()", `export class ${type.name} {`, ...lines.slice(0, -1), "}", ""].join("\n");
      });
      const content = [
        "HEADER",
        "",
        ...embeddables,
        ...(collection.comment ? [`/** ${collection.comment.replace(/\*\//g, "* /")} */`] : []),
        ...classDecorators,
        `export class ${collection.modelName} {`,
        ...keyLines,
        ...body.slice(0, -1),
        "}",
        "",
      ].join("\n");
      files.push({ path: `src/entities/${collection.modelName}.ts`, content: content.replace("HEADER", header(state, collection.modelName)) });
    });
    files.push({ path: "src/entities/index.ts", content: schema.collections.map((c) => `export * from "./${c.modelName}";`).join("\n") + "\n" });
  }

  files.push(
    docReadmeFile(mikroOrmMongoTarget, ctx, {
      steps: [
        "Install MikroORM 6 with the MongoDB driver: `npm install @mikro-orm/core @mikro-orm/mongodb`.",
        "Enable `experimentalDecorators` in `tsconfig.json`, copy `src/entities`, and list them in `MikroORM.init({ entities: [...] })`.",
        "Create the collections and indexes with `await orm.schema.createSchema()` (or `ensureIndexes()`).",
      ],
      notes: [
        "Every property has an explicit `type`, so no metadata provider (ts-morph / reflect-metadata) is needed.",
        "Embedded objects are `@Embeddable` classes stored as objects; arrays of ids are owning `@ManyToMany` sides with the inverse on the referenced entity.",
        ...notes,
      ],
    }),
  );
  return files;
}

export const mikroOrmMongoTarget: CodegenTarget = {
  id: "mikroorm-mongodb",
  title: "MikroORM (MongoDB)",
  language: "typescript",
  kind: "document",
  summary: "Entities and embeddables for the MongoDB driver, with relations and indexes.",
  docsUrl: "https://mikro-orm.io/docs/usage-with-mongo",
  supportedDbTypes: ["mongodb"],
  produces: { models: true, migrations: false },
  options: [tableNamingOption("preserve", "collection")],
  generate,
};
