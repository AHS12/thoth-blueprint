import { toPascalCase, uniqueName } from "../core/naming";
import { optionString, requireDocSchema, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { dq } from "../core/text";
import { type GeneratedFile } from "../core/types";
import { embeddedTypes, refTarget } from "./common";
import { docReadmeFile } from "./readme";
import { type DocCollection, type DocField, type DocType, isEmbedded } from "./schema";

/** Go field name: exported, with Go's initialisms (ID, URL). */
function goName(name: string, used: Set<string>): string {
  let base = toPascalCase(name).replace(/Id$/, "ID").replace(/Ids$/, "IDs").replace(/Url$/, "URL") || "Field";
  if (/^[0-9]/.test(base)) base = `F${base}`;
  return uniqueName(base, used);
}

interface GoState {
  v2: boolean;
  imports: Set<string>;
  usesPoint: boolean;
}

function scalarType(state: GoState, type: DocType | undefined): string {
  const bson = state.v2 ? "bson" : "primitive";
  const importBson = () => state.imports.add(state.v2 ? "go.mongodb.org/mongo-driver/v2/bson" : "go.mongodb.org/mongo-driver/bson/primitive");
  switch (type) {
    case "string":
      return "string";
    case "int":
      return "int32";
    case "long":
      return "int64";
    case "double":
      return "float64";
    case "decimal":
      importBson();
      return `${bson}.Decimal128`;
    case "bool":
      return "bool";
    case "date":
      state.imports.add("time");
      return "time.Time";
    case "timestamp":
      importBson();
      return `${bson}.Timestamp`;
    case "objectId":
      importBson();
      return `${bson}.ObjectID`;
    case "uuid":
    case "binary":
      importBson();
      return `${bson}.Binary`;
    case "geo":
      state.usesPoint = true;
      return "GeoJSONPoint";
    case "object":
      state.imports.add(state.v2 ? "go.mongodb.org/mongo-driver/v2/bson" : "go.mongodb.org/mongo-driver/bson");
      return "bson.M";
    default:
      return "any";
  }
}

/** Optional scalars are pointers, so a missing field and a zero value differ. */
const pointerable = (type: string) => !type.startsWith("[]") && type !== "any" && type !== "bson.M";

function structFields(
  state: GoState,
  schemaFields: readonly DocField[],
  types: Map<string, string>,
  describe: (f: DocField) => string | undefined,
  keyRow?: [string, string, string, string],
): string[] {
  const used = new Set<string>(["ID"]);
  const rows: [string, string, string, string][] = keyRow ? [keyRow] : [];
  for (const field of schemaFields) {
    const name = goName(field.name, used);
    let type: string;
    if (field.type === "array") {
      const item = isEmbedded(field) ? types.get(field.id) ?? "bson.M" : scalarType(state, field.itemType);
      type = `[]${item}`;
    } else if (isEmbedded(field)) {
      type = `*${types.get(field.id) ?? "bson.M"}`;
    } else {
      type = scalarType(state, field.type);
      if (!field.required && pointerable(type)) type = `*${type}`;
    }
    const omit = field.required ? "" : ",omitempty";
    const tag = `\`bson:${dq(`${field.name}${omit}`)} json:${dq(`${field.name}${omit}`)}\``;
    rows.push([name, type, tag, describe(field) ?? ""]);
  }
  // Comments go above their field. Like gofmt, align each run of fields between comment lines on its own.
  const sections: (typeof rows)[] = [];
  for (const row of rows) {
    const last = sections[sections.length - 1];
    if (!last || row[3]) sections.push([row]);
    else last.push(row);
  }
  return sections.flatMap((section) => {
    const w1 = Math.max(0, ...section.map((r) => r[0].length));
    const w2 = Math.max(0, ...section.map((r) => r[1].length));
    return section.map(([n, t, tag, c]) => `${c ? `\t// ${c}\n` : ""}\t${n.padEnd(w1)} ${t.padEnd(w2)} ${tag}`);
  });
}

function generate(ctx: CodegenContext): GeneratedFile[] {
  const schema = requireDocSchema(ctx);
  const v2 = optionString(ctx, "driver", "v2") !== "v1";
  const pkg = optionString(ctx, "package", "models").replace(/[^A-Za-z0-9_]/g, "") || "models";
  const embedded = embeddedTypes(schema);
  const embeddedNames = new Map([...embedded.byFieldId].map(([id, t]) => [id, t.name]));
  const files: GeneratedFile[] = [];

  const describe = (f: DocField): string | undefined => {
    const target = refTarget(schema, f);
    return [
      target ? `references ${target.name}.${f.ref?.field}` : undefined,
      f.enumValues.length ? `one of: ${f.enumValues.join(", ")}` : undefined,
      f.comment?.replace(/\n/g, " "),
    ].filter(Boolean).join("; ") || undefined;
  };

  const keyType = (state: GoState, c: DocCollection) => scalarType(state, c.key.type === "string" || c.key.type === "int" || c.key.type === "long" || c.key.type === "uuid" || c.key.type === "objectId" ? c.key.type : "objectId");

  if (ctx.options.models) {
    const state: GoState = { v2, imports: new Set(), usesPoint: false };
    const blocks: string[] = [];
    for (const collection of schema.collections) {
      const key = keyType(state, collection);
      blocks.push(
        [
          `// ${collection.modelName} is a document of the ${dq(collection.name)} collection.${collection.comment ? `\n// ${collection.comment.replace(/\n/g, " ")}` : ""}`,
          `type ${collection.modelName} struct {`,
          ...structFields(state, collection.fields, embeddedNames, describe, ["ID", key, `\`bson:"${collection.key.name},omitempty" json:"id"\``, ""]),
          "}",
        ].join("\n"),
      );
      for (const type of embedded.ofCollection.get(collection.id) ?? []) {
        const rows = structFields(state, type.field.children, embeddedNames, describe);
        blocks.push([`// ${type.name} is embedded in ${collection.name}.${type.field.path}.`, `type ${type.name} struct {`, ...rows, "}"].join("\n"));
      }
    }
    if (state.usesPoint) {
      blocks.push('// GeoJSONPoint is a GeoJSON point: Coordinates are [longitude, latitude].\ntype GeoJSONPoint struct {\n\tType        string     `bson:"type" json:"type"`\n\tCoordinates [2]float64 `bson:"coordinates" json:"coordinates"`\n}');
    }
    const nameWidth = Math.max(0, ...schema.collections.map((c) => c.modelName.length + "Collection".length));
    const names = [
      "// Collection names.",
      "const (",
      ...schema.collections.map((c) => `\t${`${c.modelName}Collection`.padEnd(nameWidth)} = ${dq(c.name)}`),
      ")",
    ].join("\n");
    files.push({ path: `${pkg}/models.go`, content: goFile(pkg, state.imports, [names, ...blocks]) });
  }

  if (ctx.options.migrations) {
    const imports = new Set(["context", v2 ? "go.mongodb.org/mongo-driver/v2/bson" : "go.mongodb.org/mongo-driver/bson", v2 ? "go.mongodb.org/mongo-driver/v2/mongo" : "go.mongodb.org/mongo-driver/mongo", v2 ? "go.mongodb.org/mongo-driver/v2/mongo/options" : "go.mongodb.org/mongo-driver/mongo/options"]);
    const body: string[] = [];
    for (const collection of schema.collections) {
      const models: string[] = [];
      const add = (keys: { path: string; order: number }[], name: string | undefined, unique: boolean) => {
        const d = keys.map((k) => `{Key: ${dq(k.path)}, Value: ${k.order}}`).join(", ");
        const opts = ["options.Index()", ...(name ? [`SetName(${dq(name)})`] : []), ...(unique ? ["SetUnique(true)"] : [])].join(".");
        models.push(`\t\t{Keys: bson.D{${d}}, Options: ${opts}},`);
      };
      const walk = (fields: readonly DocField[]) => {
        for (const f of fields) {
          if (f.unique) add([{ path: f.path, order: 1 }], undefined, true);
          walk(f.children);
        }
      };
      walk(collection.fields);
      for (const index of collection.indexes) add(index.keys, index.name, index.unique);
      if (!models.length) continue;
      body.push(
        `\tif _, err := db.Collection(${collection.modelName}Collection).Indexes().CreateMany(ctx, []mongo.IndexModel{`,
        ...models,
        "\t}); err != nil {",
        `\t\treturn err`,
        "\t}",
      );
    }
    const fn = [
      "// EnsureIndexes creates the indexes drawn in the diagram. It's safe to run on every start:",
      "// MongoDB skips indexes that already exist with the same keys and options.",
      "func EnsureIndexes(ctx context.Context, db *mongo.Database) error {",
      ...body,
      "\treturn nil",
      "}",
    ].join("\n");
    if (!body.length) {
      imports.clear();
      imports.add("context");
      imports.add(v2 ? "go.mongodb.org/mongo-driver/v2/mongo" : "go.mongodb.org/mongo-driver/mongo");
    }
    files.push({ path: `${pkg}/indexes.go`, content: goFile(pkg, imports, [fn]) });
  }

  files.push(
    docReadmeFile(goMongoTarget, ctx, {
      steps: [
        v2 ? "Add the driver: `go get go.mongodb.org/mongo-driver/v2`." : "Add the driver: `go get go.mongodb.org/mongo-driver`.",
        `Copy the \`${pkg}\` folder into your module and run \`go build ./...\`.`,
        ...(ctx.options.migrations ? ["Call `models.EnsureIndexes(ctx, client.Database(\"…\"))` once at startup."] : []),
      ],
      notes: [
        "Optional fields are pointers with `omitempty`; arrays and maps use their zero value.",
        "References are id fields; the comment on each names the collection it points at.",
      ],
    }),
  );
  return files;
}

function goFile(pkg: string, imports: Set<string>, blocks: string[]): string {
  const list = [...imports].sort();
  const std = list.filter((i) => !i.includes("."));
  const ext = list.filter((i) => i.includes("."));
  const importBlock = list.length
    ? ["import (", ...std.map((i) => `\t${dq(i)}`), ...(std.length && ext.length ? [""] : []), ...ext.map((i) => `\t${dq(i)}`), ")", ""]
    : [];
  return [`// Code generated by ThothBlueprint. Review before use.`, "", `package ${pkg}`, "", ...importBlock, blocks.join("\n\n"), ""].join("\n");
}

export const goMongoTarget: CodegenTarget = {
  id: "go-mongodb",
  title: "Go (MongoDB driver)",
  language: "go",
  kind: "document",
  summary: "Structs with bson/json tags and an EnsureIndexes function for the official driver.",
  docsUrl: "https://www.mongodb.com/docs/drivers/go/current/",
  supportedDbTypes: ["mongodb"],
  produces: { models: true, migrations: true },
  options: [
    {
      key: "driver",
      label: "Driver version",
      type: "select",
      default: "v2",
      choices: [
        { value: "v2", label: "v2 (mongo-driver/v2)" },
        { value: "v1", label: "v1 (mongo-driver)" },
      ],
    },
    { key: "package", label: "Package name", type: "text", default: "models" },
    tableNamingOption("preserve", "collection"),
  ],
  generate,
};
