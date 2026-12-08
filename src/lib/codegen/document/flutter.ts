import { toCamelCase, toSnakeCase, uniqueName } from "../core/naming";
import { requireDocSchema, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { type GeneratedFile } from "../core/types";
import { embeddedTypes, refTarget } from "./common";
import { docReadmeFile } from "./readme";
import { type DocCollection, type DocField, type DocSchema, isEmbedded } from "./schema";

const DART_RESERVED = new Set([
  "abstract", "as", "assert", "async", "await", "break", "case", "catch", "class", "const", "continue",
  "covariant", "default", "deferred", "do", "dynamic", "else", "enum", "export", "extends", "extension",
  "external", "factory", "false", "final", "finally", "for", "function", "get", "hide", "if", "implements",
  "import", "in", "interface", "is", "late", "library", "mixin", "new", "null", "on", "operator", "part",
  "required", "rethrow", "return", "set", "show", "static", "super", "switch", "sync", "this", "throw",
  "true", "try", "typedef", "var", "void", "while", "with", "yield", "id", "hashCode", "runtimeType",
]);

/** A Dart single-quoted string literal. */
export const dartString = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\$/g, "\\$").replace(/\n/g, "\\n")}'`;

function dartName(name: string, used: Set<string>): string {
  let base = toCamelCase(name) || "field";
  if (/^[0-9]/.test(base)) base = `f${base}`;
  if (DART_RESERVED.has(base)) base = `${base}Value`;
  return uniqueName(base, used);
}

interface Conv {
  type: string;
  /** Reads a non-null value `v` (dynamic). */
  read: (v: string) => string;
  /** Writes a non-null value `x`. */
  write: (x: string) => string;
}

const same = (x: string) => x;

function scalarConv(schema: DocSchema, field: DocField, type: DocField["type"] | undefined, names: Map<string, string>): Conv {
  switch (type) {
    case "string":
      return { type: "String", read: (v) => `${v} as String`, write: same };
    case "int":
    case "long":
      return { type: "int", read: (v) => `(${v} as num).toInt()`, write: same };
    case "double":
    case "decimal":
      return { type: "double", read: (v) => `(${v} as num).toDouble()`, write: same };
    case "bool":
      return { type: "bool", read: (v) => `${v} as bool`, write: same };
    case "timestamp":
    case "date":
      return { type: "DateTime", read: (v) => `(${v} as Timestamp).toDate()`, write: (x) => `Timestamp.fromDate(${x})` };
    case "geo":
      return { type: "GeoPoint", read: (v) => `${v} as GeoPoint`, write: same };
    case "reference":
      return { type: "DocumentReference<Map<String, dynamic>>", read: (v) => `${v} as DocumentReference<Map<String, dynamic>>`, write: same };
    case "binary":
      return { type: "Blob", read: (v) => `${v} as Blob`, write: same };
    case "vector":
      return { type: "VectorValue", read: (v) => `${v} as VectorValue`, write: same };
    case "object": {
      const name = isEmbedded(field) ? names.get(field.id) : undefined;
      if (name) return { type: name, read: (v) => `${name}.fromMap(Map<String, dynamic>.from(${v} as Map))`, write: (x) => `${x}.toMap()` };
      return { type: "Map<String, dynamic>", read: (v) => `Map<String, dynamic>.from(${v} as Map)`, write: same };
    }
    default:
      void schema;
      return { type: "Object", read: (v) => `${v} as Object`, write: same };
  }
}

interface Prop {
  field: DocField;
  name: string;
  type: string;
  nullable: boolean;
  list: boolean;
  defaultValue?: string | undefined;
  conv: Conv;
}

function props(schema: DocSchema, fields: readonly DocField[], names: Map<string, string>): Prop[] {
  const used = new Set<string>(["id"]);
  return fields.map((field) => {
    const name = dartName(field.name, used);
    if (field.type === "array") {
      const conv = scalarConv(schema, field, field.itemType, names);
      return { field, name, type: `List<${conv.type}>`, nullable: false, list: true, defaultValue: field.required ? undefined : "const []", conv };
    }
    const conv = scalarConv(schema, field, field.type, names);
    const def = field.default && ["String", "int", "double", "bool"].includes(conv.type)
      ? field.default.kind === "string" ? dartString(field.default.value) : conv.type === "double" && field.default.kind === "number" && Number.isInteger(field.default.value) ? `${field.default.value}.0` : String(field.default.value)
      : undefined;
    const nullable = (!field.required && !def) || field.type === "null";
    return { field, name, type: conv.type, nullable, list: false, defaultValue: def, conv };
  });
}

function readExpr(p: Prop): string {
  const v = `data[${dartString(p.field.name)}]`;
  if (p.list) return `(${v} as List<dynamic>? ?? const []).map((e) => ${p.conv.read("e")}).toList()`;
  if (p.field.type === "null") return v;
  if (p.defaultValue) return `${v} == null ? ${p.defaultValue} : ${p.conv.read(v)}`;
  if (p.nullable) return `${v} == null ? null : ${p.conv.read(v)}`;
  return p.conv.read(v);
}

function writeEntry(p: Prop): string {
  const key = dartString(p.field.name);
  if (p.list) return `${key}: ${p.conv.write === same ? p.name : `${p.name}.map((e) => ${p.conv.write("e")}).toList()`}`;
  if (p.nullable) return `if (${p.name} != null) ${key}: ${p.conv.write(`${p.name}!`)}`;
  return `${key}: ${p.conv.write(p.name)}`;
}

function dartClass(name: string, doc: string, list: Prop[], collection: DocCollection | null, schema: DocSchema): string {
  const docLines = (f: DocField) => {
    const target = refTarget(schema, f);
    const parts = [f.comment, target ? `References ${target.path}.` : undefined, f.enumValues.length ? `One of: ${f.enumValues.join(", ")}.` : undefined].filter(Boolean);
    return parts.length ? [`  /// ${parts.join(" ").replace(/\n/g, " ")}`] : [];
  };
  const ctorArgs = [
    ...(collection ? ["    this.id,"] : []),
    ...list.map((p) => (p.defaultValue ? `    this.${p.name} = ${p.defaultValue},` : p.nullable ? `    this.${p.name},` : `    required this.${p.name},`)),
  ];
  const fields = [
    ...(collection ? ["  /// The document id: part of the document's path, not a stored field.", "  final String? id;", ""] : []),
    ...list.flatMap((p) => [...docLines(p.field), `  final ${p.type}${p.nullable ? "?" : ""} ${p.name};`, ""]),
  ];
  const fromMap = [
    `  factory ${name}.fromMap(Map<String, dynamic> data${collection ? ", {String? id}" : ""}) {`,
    `    return ${name}(`,
    ...(collection ? ["      id: id,"] : []),
    ...list.map((p) => `      ${p.name}: ${readExpr(p)},`),
    "    );",
    "  }",
  ];
  const fromFirestore = collection
    ? [
        "",
        `  factory ${name}.fromFirestore(DocumentSnapshot<Map<String, dynamic>> snapshot, SnapshotOptions? options) {`,
        `    return ${name}.fromMap(snapshot.data() ?? const <String, dynamic>{}, id: snapshot.id);`,
        "  }",
      ]
    : [];
  const toMap = [
    "  Map<String, dynamic> toMap() {",
    "    return <String, dynamic>{",
    ...list.map((p) => `      ${writeEntry(p)},`),
    "    };",
    "  }",
  ];
  return [
    `/// ${doc}`,
    `class ${name} {`,
    `  const ${name}(${ctorArgs.length ? "{" : ""}`,
    ...ctorArgs,
    `  ${ctorArgs.length ? "}" : ""});`,
    "",
    ...fields,
    ...fromMap,
    ...fromFirestore,
    "",
    ...toMap,
    "}",
  ].join("\n");
}

function parentParams(schema: DocSchema, collection: DocCollection): { params: string[]; path: string } {
  const chain: DocCollection[] = [];
  let current: DocCollection | undefined = collection;
  for (let guard = 0; current && guard < 64; guard++) {
    chain.unshift(current);
    current = current.parentId ? schema.byId.get(current.parentId) : undefined;
  }
  const params: string[] = [];
  const parts: string[] = [];
  chain.forEach((c, i) => {
    parts.push(dartString(c.name).slice(1, -1));
    const child = chain[i + 1];
    if (child) {
      let param = toCamelCase(child.parentDocParam || `${c.modelName}Id`) || "parentId";
      while (params.includes(param)) param = `${param}2`;
      params.push(param);
      parts.push(`$${param}`);
    }
  });
  return { params, path: `'${parts.join("/")}'` };
}

function generate(ctx: CodegenContext): GeneratedFile[] {
  const schema = requireDocSchema(ctx);
  const embedded = embeddedTypes(schema, DART_RESERVED);
  const names = new Map([...embedded.byFieldId].map(([id, t]) => [id, t.name]));
  const classes: string[] = [];
  const refs: string[] = [];
  for (const collection of schema.collections) {
    for (const type of embedded.ofCollection.get(collection.id) ?? []) {
      classes.push(dartClass(type.name, `A map in ${collection.path}: ${type.field.path}.`, props(schema, type.field.children, names), null, schema));
    }
    classes.push(dartClass(collection.modelName, `A document in ${collection.path}.${collection.comment ? ` ${collection.comment.replace(/\n/g, " ")}` : ""}`, props(schema, collection.fields, names), collection, schema));

    const { params, path } = parentParams(schema, collection);
    const fn = toCamelCase(collection.name) || toCamelCase(collection.modelName);
    const converter = `withConverter<${collection.modelName}>(\n        fromFirestore: ${collection.modelName}.fromFirestore,\n        toFirestore: (value, _) => value.toMap(),\n      )`;
    refs.push(
      `/// ${collection.path}`,
      `CollectionReference<${collection.modelName}> ${fn}Ref(FirebaseFirestore db${params.map((p) => `, String ${p}`).join("")}) =>\n    db.collection(${path}).${converter};`,
      "",
    );
    if (collection.parentId || collection.isCollectionGroup) {
      refs.push(`/// Every ${collection.name} collection, across all parents.`, `Query<${collection.modelName}> ${fn}Group(FirebaseFirestore db) =>\n    db.collectionGroup(${dartString(collection.name)}).${converter};`, "");
    }
  }
  const fileName = `${toSnakeCase(schema.name) || "firestore"}_models.dart`.replace(/^_+/, "");
  const files: GeneratedFile[] = [];
  if (ctx.options.models) {
    files.push({
      path: `lib/models/${fileName}`,
      content: [
        `// ${schema.name}: Firestore models. Generated by ThothBlueprint.`,
        "",
        "import 'package:cloud_firestore/cloud_firestore.dart';",
        "",
        classes.join("\n\n"),
        "",
        ...refs,
      ].join("\n").replace(/\n+$/, "\n"),
    });
  }
  files.push(
    docReadmeFile(flutterTarget, ctx, {
      steps: [
        "Add the plugin: `flutter pub add cloud_firestore`.",
        `Copy \`lib/models/${fileName}\` and use the typed references, e.g. \`usersRef(FirebaseFirestore.instance).get()\`.`,
        "Run `dart format lib/models` and `dart analyze`.",
      ],
      notes: [
        "Timestamps are read as `DateTime` and written back as `Timestamp`.",
        "Optional fields are nullable and left out of `toMap()` when null; optional arrays default to an empty list.",
        "`VectorValue` needs cloud_firestore 5.5 or later.",
      ],
    }),
  );
  return files;
}

export const flutterTarget: CodegenTarget = {
  id: "firestore-flutter",
  title: "Flutter (cloud_firestore)",
  language: "dart",
  kind: "document",
  summary: "Model classes with fromFirestore / toMap and withConverter collection references.",
  docsUrl: "https://firebase.google.com/docs/firestore/query-data/get-data?platform=flutter#custom_objects",
  supportedDbTypes: ["firestore"],
  produces: { models: true, migrations: false },
  options: [tableNamingOption("preserve", "collection")],
  generate,
};
