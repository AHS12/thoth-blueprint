import { toCamelCase } from "../core/naming";
import { optionString, requireDocSchema, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { type GeneratedFile } from "../core/types";
import { embeddedTypes, refTarget } from "./common";
import { docReadmeFile } from "./readme";
import { type DocCollection, type DocField, type DocSchema, isEmbedded } from "./schema";

const propKey = (name: string) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name));

interface TsState {
  admin: boolean;
  types: Set<string>;
}

function valueType(state: TsState, schema: DocSchema, field: DocField, type: DocField["type"] | undefined, embeddedName?: string): string {
  switch (type) {
    case "string":
      return field.enumValues.length ? field.enumValues.map((v) => JSON.stringify(v)).join(" | ") : "string";
    case "int":
    case "long":
    case "double":
    case "decimal":
      return "number";
    case "bool":
      return "boolean";
    case "timestamp":
    case "date":
      state.types.add("Timestamp");
      return "Timestamp";
    case "geo":
      state.types.add("GeoPoint");
      return "GeoPoint";
    case "reference": {
      state.types.add("DocumentReference");
      const target = refTarget(schema, field);
      return target ? `DocumentReference<${target.modelName}>` : "DocumentReference";
    }
    case "binary":
      if (state.admin) return "Uint8Array";
      state.types.add("Bytes");
      return "Bytes";
    case "vector":
      state.types.add("VectorValue");
      return "VectorValue";
    case "object":
      return embeddedName ?? "Record<string, unknown>";
    case "null":
      return "null";
    default:
      return "unknown";
  }
}

function interfaceBody(state: TsState, schema: DocSchema, fields: readonly DocField[], names: Map<string, string>): string[] {
  const out: string[] = [];
  for (const field of fields) {
    const embeddedName = isEmbedded(field) ? names.get(field.id) : undefined;
    let type =
      field.type === "array"
        ? `${wrap(valueType(state, schema, field, field.itemType, embeddedName))}[]`
        : valueType(state, schema, field, field.type, embeddedName);
    const target = refTarget(schema, field);
    const docs = [
      field.comment,
      target && field.type !== "reference" && field.itemType !== "reference" ? `Id of a ${target.path} document.` : undefined,
    ].filter(Boolean);
    if (!field.required && field.type !== "null") type = `${type} | null`;
    if (docs.length) out.push(`  /** ${docs.join(" ").replace(/\*\//g, "* /")} */`);
    out.push(`  ${propKey(field.name)}${field.required ? "" : "?"}: ${type};`);
  }
  return out;
}

const wrap = (type: string) => (type.includes("|") ? `(${type})` : type);

/** Parameters naming the parent documents of a (sub)collection, outermost first. */
function pathParams(schema: DocSchema, collection: DocCollection): { names: string[]; segments: string[] } {
  const chain: DocCollection[] = [];
  let current: DocCollection | undefined = collection;
  for (let guard = 0; current && guard < 64; guard++) {
    chain.unshift(current);
    current = current.parentId ? schema.byId.get(current.parentId) : undefined;
  }
  const names: string[] = [];
  const segments: string[] = [];
  chain.forEach((c, i) => {
    segments.push(JSON.stringify(c.name));
    const child = chain[i + 1];
    if (child) {
      let param = toCamelCase(child.parentDocParam || `${c.modelName}Id`) || `${toCamelCase(c.modelName)}Id`;
      while (names.includes(param)) param = `${param}_`;
      names.push(param);
      segments.push(param);
    }
  });
  return { names, segments };
}

/** `users/${userId}/orders` as a template literal body, from the web SDK's path segments. */
function adminPath(segments: readonly string[]): string {
  return segments
    .map((s) => (s.startsWith('"') ? (JSON.parse(s) as string).replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${") : `\${${s}}`))
    .join("/");
}

function generate(ctx: CodegenContext): GeneratedFile[] {
  const schema = requireDocSchema(ctx);
  const admin = optionString(ctx, "sdk", "web") === "admin";
  const state: TsState = { admin, types: new Set() };
  const embedded = embeddedTypes(schema);
  const names = new Map([...embedded.byFieldId].map(([id, t]) => [id, t.name]));
  const blocks: string[] = [];

  for (const collection of schema.collections) {
    for (const type of embedded.ofCollection.get(collection.id) ?? []) {
      blocks.push([`/** Map in ${collection.path}: ${type.field.path}. */`, `export interface ${type.name} {`, ...interfaceBody(state, schema, type.field.children, names), "}"].join("\n"));
    }
    const doc = [`Document in ${collection.path}.`, collection.comment].filter(Boolean).join(" ");
    blocks.push([`/** ${doc.replace(/\*\//g, "* /")} */`, `export interface ${collection.modelName} {`, ...interfaceBody(state, schema, collection.fields, names), "}"].join("\n"));
  }

  const helpers: string[] = [];
  for (const collection of schema.collections) {
    const { names: params, segments } = pathParams(schema, collection);
    const fnBase = toCamelCase(collection.name) || toCamelCase(collection.modelName);
    const signature = ["db: Firestore", ...params.map((p) => `${p}: string`)].join(", ");
    const colName = collection.parentId ? `${fnBase}Of` : `${fnBase}Collection`;
    if (admin) {
      helpers.push(
        `/** ${collection.path} */`,
        `export const ${colName} = (${signature}) =>`,
        `  db.collection(\`${adminPath(segments)}\`).withConverter(converter<${collection.modelName}>());`,
        "",
      );
    } else {
      helpers.push(
        `/** ${collection.path} */`,
        `export const ${colName} = (${signature}) =>`,
        `  collection(db, ${segments.join(", ")}).withConverter(converter<${collection.modelName}>());`,
        "",
      );
    }
    if (collection.isCollectionGroup || collection.parentId) {
      helpers.push(
        `/** Every ${collection.name} collection, across all parents. */`,
        admin
          ? `export const ${fnBase}Group = (db: Firestore) => db.collectionGroup(${JSON.stringify(collection.name)}).withConverter(converter<${collection.modelName}>());`
          : `export const ${fnBase}Group = (db: Firestore) => collectionGroup(db, ${JSON.stringify(collection.name)}).withConverter(converter<${collection.modelName}>());`,
        "",
      );
    }
  }

  const usesGroup = schema.collections.some((c) => c.isCollectionGroup || c.parentId);
  const valueImports = [...state.types].filter((t) => ["Timestamp", "GeoPoint", "Bytes", "VectorValue"].includes(t));
  const typeImports = [...state.types].filter((t) => t === "DocumentReference");
  // firebase-admin/firestore doesn't re-export VectorValue; it comes from @google-cloud/firestore (a dependency of firebase-admin).
  const adminTypes = [...valueImports.filter((t) => t !== "VectorValue"), ...typeImports, "DocumentData", "Firestore", "FirestoreDataConverter", "QueryDocumentSnapshot", "WithFieldValue"].sort();
  const importLine = admin
    ? [
        `import {\n  ${adminTypes.map((t) => `type ${t}`).join(",\n  ")},\n} from "firebase-admin/firestore";`,
        ...(valueImports.includes("VectorValue") ? ['import type { VectorValue } from "@google-cloud/firestore";'] : []),
      ].join("\n")
    : `import {\n  ${[
        "collection",
        ...(usesGroup ? ["collectionGroup"] : []),
        ...[...valueImports, ...typeImports, "DocumentData", "Firestore", "FirestoreDataConverter", "QueryDocumentSnapshot", "SnapshotOptions", "WithFieldValue"].map((t) => `type ${t}`),
      ].join(",\n  ")},\n} from "firebase/firestore";`;

  const converter = admin
    ? [
        "/** Reads and writes documents as plain typed objects. The document id is `snapshot.id`. */",
        "export function converter<T extends DocumentData>(): FirestoreDataConverter<T> {",
        "  return {",
        "    toFirestore(data: WithFieldValue<T>): DocumentData {",
        "      return data as DocumentData;",
        "    },",
        "    fromFirestore(snapshot: QueryDocumentSnapshot): T {",
        "      return snapshot.data() as T;",
        "    },",
        "  };",
        "}",
      ]
    : [
        "/** Reads and writes documents as plain typed objects. The document id is `snapshot.id`. */",
        "export function converter<T extends DocumentData>(): FirestoreDataConverter<T> {",
        "  return {",
        "    toFirestore(data: WithFieldValue<T>): DocumentData {",
        "      return data as DocumentData;",
        "    },",
        "    fromFirestore(snapshot: QueryDocumentSnapshot, options?: SnapshotOptions): T {",
        "      return snapshot.data(options) as T;",
        "    },",
        "  };",
        "}",
      ];

  const content = [
    `// ${schema.name}: typed Firestore models (${admin ? "Admin SDK" : "web modular SDK"}). Generated by ThothBlueprint.`,
    importLine,
    "",
    blocks.join("\n\n"),
    "",
    ...converter,
    "",
    ...helpers,
  ].join("\n");

  const files: GeneratedFile[] = [];
  if (ctx.options.models) files.push({ path: "src/firestore/schema.ts", content: content.replace(/\n+$/, "\n") });
  files.push(
    docReadmeFile(firebaseTsTarget, ctx, {
      steps: [
        admin ? "Install the Admin SDK: `npm install firebase-admin`." : "Install the SDK: `npm install firebase`.",
        "Copy `src/firestore/schema.ts` and use the collection helpers, e.g. `getDocs(usersCollection(db))` or `addDoc(ordersOf(db, userId), order)`.",
        "Deploy indexes and rules with the `firestore.indexes.json` and `firestore.rules` exports (File → Export).",
      ],
      notes: [
        "Optional fields are `?: T | null`; required fields must be present on every write.",
        "The document id isn't part of the interfaces: read it from `snapshot.id`.",
        "String fields that reference another collection hold its document id; `Reference` fields are typed `DocumentReference<T>`.",
      ],
    }),
  );
  return files;
}

export const firebaseTsTarget: CodegenTarget = {
  id: "firestore-ts",
  title: "Firebase SDK (TypeScript)",
  language: "typescript",
  kind: "document",
  summary: "Interfaces, a typed converter and collection helpers, including subcollections.",
  docsUrl: "https://firebase.google.com/docs/firestore/query-data/get-data#custom_objects",
  supportedDbTypes: ["firestore"],
  produces: { models: true, migrations: false },
  options: [
    {
      key: "sdk",
      label: "SDK",
      type: "select",
      default: "web",
      choices: [
        { value: "web", label: "Web (firebase/firestore)" },
        { value: "admin", label: "Admin (firebase-admin)" },
      ],
    },
    tableNamingOption("preserve", "collection"),
  ],
  generate,
};
