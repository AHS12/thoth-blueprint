import { PYTHON_RESERVED, toCamelCase, toSnakeCase, uniqueName } from "../core/naming";
import { optionString, requireDocSchema, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { type GeneratedFile } from "../core/types";
import { embeddedTypes, refTarget } from "./common";
import { docReadmeFile } from "./readme";
import { type DocCollection, type DocField, type DocSchema, isEmbedded } from "./schema";

/**
 * Firestore models for the native client SDKs: Kotlin (Android), Swift (iOS)
 * and Python (google-cloud-firestore / firebase-admin).
 */

/** Parent document parameters and the path pieces of a (sub)collection. */
function pathParts(schema: DocSchema, collection: DocCollection): { params: string[]; parts: ({ text: string } | { param: string })[] } {
  const chain: DocCollection[] = [];
  let current: DocCollection | undefined = collection;
  for (let guard = 0; current && guard < 64; guard++) {
    chain.unshift(current);
    current = current.parentId ? schema.byId.get(current.parentId) : undefined;
  }
  const params: string[] = [];
  const parts: ({ text: string } | { param: string })[] = [];
  chain.forEach((c, i) => {
    parts.push({ text: c.name });
    const child = chain[i + 1];
    if (child) {
      let param = toCamelCase(child.parentDocParam || `${c.modelName}Id`) || "parentId";
      while (params.includes(param)) param = `${param}2`;
      params.push(param);
      parts.push({ param });
    }
  });
  return { params, parts };
}

const isTimestampLike = (field: DocField) => /^(created|updated)(At|_at|On|_on)?$/i.test(field.name) && (field.type === "timestamp" || field.type === "date");

// ---- Kotlin ----------------------------------------------------------------------

const KOTLIN_RESERVED = new Set([
  "as", "break", "class", "continue", "do", "else", "false", "for", "fun", "if", "in", "interface", "is",
  "null", "object", "package", "return", "super", "this", "throw", "true", "try", "typealias", "typeof",
  "val", "var", "when", "while", "id",
]);

const ktString = (value: string) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$/g, "\\$")}"`;

function kotlinGenerate(ctx: CodegenContext): GeneratedFile[] {
  const schema = requireDocSchema(ctx);
  const pkg = optionString(ctx, "package", "com.example.firestore").replace(/[^A-Za-z0-9_.]/g, "") || "com.example.firestore";
  const embedded = embeddedTypes(schema, KOTLIN_RESERVED);
  const names = new Map([...embedded.byFieldId].map(([id, t]) => [id, t.name]));
  const imports = new Set<string>();

  const kType = (field: DocField, type: DocField["type"] | undefined): { type: string; zero?: string | undefined } => {
    switch (type) {
      case "string": return { type: "String", zero: '""' };
      case "int":
      case "long": return { type: "Long", zero: "0L" };
      case "double":
      case "decimal": return { type: "Double", zero: "0.0" };
      case "bool": return { type: "Boolean", zero: "false" };
      case "timestamp":
      case "date": imports.add("com.google.firebase.Timestamp"); return { type: "Timestamp" };
      case "geo": imports.add("com.google.firebase.firestore.GeoPoint"); return { type: "GeoPoint" };
      case "reference": imports.add("com.google.firebase.firestore.DocumentReference"); return { type: "DocumentReference" };
      case "binary": imports.add("com.google.firebase.firestore.Blob"); return { type: "Blob" };
      case "vector": imports.add("com.google.firebase.firestore.VectorValue"); return { type: "VectorValue" };
      case "object": {
        const name = isEmbedded(field) ? names.get(field.id) : undefined;
        return name ? { type: name } : { type: "Map<String, Any?>", zero: "emptyMap()" };
      }
      default: return { type: "Any" };
    }
  };

  const property = (field: DocField, used: Set<string>): string[] => {
    let name = toCamelCase(field.name) || "field";
    if (/^[0-9]/.test(name)) name = `f${name}`;
    name = uniqueName(name, used);
    const ident = KOTLIN_RESERVED.has(name) ? `\`${name}\`` : name;
    const annotations: string[] = [];
    if (name !== field.name) {
      imports.add("com.google.firebase.firestore.PropertyName");
      annotations.push(`@get:PropertyName(${ktString(field.name)}) @set:PropertyName(${ktString(field.name)})`);
    }
    let decl: string;
    if (field.type === "array") {
      const item = kType(field, field.itemType);
      decl = `var ${ident}: List<${item.type}> = emptyList()`;
    } else {
      const t = kType(field, field.type);
      const serverTime = isTimestampLike(field);
      if (serverTime) {
        imports.add("com.google.firebase.firestore.ServerTimestamp");
        annotations.push("@ServerTimestamp");
      }
      const def = field.default && t.zero !== undefined
        ? field.default.kind === "string" ? ktString(field.default.value) : t.type === "Long" ? `${field.default.value}L` : t.type === "Double" && Number.isInteger(field.default.value) ? `${field.default.value}.0` : String(field.default.value)
        : undefined;
      // Firestore needs a no-argument constructor: every property gets a default.
      if (field.required && !serverTime && (def || t.zero)) decl = `var ${ident}: ${t.type} = ${def ?? t.zero}`;
      else decl = `var ${ident}: ${t.type}? = ${def ?? "null"}`;
    }
    const target = refTarget(schema, field);
    const docs = [field.comment, target ? `References ${target.path}.` : undefined, field.enumValues.length ? `One of: ${field.enumValues.join(", ")}.` : undefined].filter(Boolean);
    return [...(docs.length ? [`    /** ${docs.join(" ").replace(/\*\//g, "* /")} */`] : []), `    ${[...annotations, decl].join(" ")},`];
  };

  const classes: string[] = [];
  for (const collection of schema.collections) {
    for (const type of embedded.ofCollection.get(collection.id) ?? []) {
      const used = new Set<string>();
      classes.push([`/** A map in ${collection.path}: ${type.field.path}. */`, `data class ${type.name}(`, ...type.field.children.flatMap((f) => property(f, used)), ")"].join("\n"));
    }
    imports.add("com.google.firebase.firestore.DocumentId");
    const used = new Set<string>(["id"]);
    classes.push(
      [
        `/** A document in ${collection.path}.${collection.comment ? ` ${collection.comment.replace(/\n/g, " ").replace(/\*\//g, "* /")}` : ""} */`,
        `data class ${collection.modelName}(`,
        "    @DocumentId var id: String? = null,",
        ...collection.fields.flatMap((f) => property(f, used)),
        ")",
      ].join("\n"),
    );
  }
  const paths = schema.collections.map((c) => {
    const { params, parts } = pathParts(schema, c);
    const template = parts.map((p) => ("text" in p ? p.text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$/g, "\\$") : `$${p.param}`)).join("/");
    const fn = toCamelCase(c.name) || toCamelCase(c.modelName);
    return params.length
      ? `    fun ${fn}(${params.map((p) => `${p}: String`).join(", ")}) = "${template}"`
      : `    const val ${(toSnakeCase(c.name) || toSnakeCase(c.modelName)).toUpperCase()} = "${template}"`;
  });
  const content = [
    `// ${schema.name}: Firestore models. Generated by ThothBlueprint.`,
    `package ${pkg}`,
    "",
    ...[...imports].sort().map((i) => `import ${i}`),
    "",
    classes.join("\n\n"),
    "",
    "/** Collection paths, for db.collection(...). */",
    "object FirestorePaths {",
    ...paths,
    "}",
    "",
  ].join("\n");
  const files: GeneratedFile[] = [];
  if (ctx.options.models) files.push({ path: `app/src/main/java/${pkg.replace(/\./g, "/")}/FirestoreModels.kt`, content });
  files.push(
    docReadmeFile(kotlinTarget, ctx, {
      steps: [
        "Add the Firestore dependency (`com.google.firebase:firebase-firestore`) through the Firebase BoM.",
        `Copy \`FirestoreModels.kt\` into the \`${pkg}\` package.`,
        "Read and write with `toObject(User::class.java)` / `set(user)`, e.g. `db.collection(FirestorePaths.USERS)`.",
      ],
      notes: [
        "Every property has a default so Firestore can use the no-argument constructor; optional fields default to null.",
        "Timestamp fields named createdAt / updatedAt are `@ServerTimestamp`: leave them null on write and the server fills them in.",
      ],
    }),
  );
  return files;
}

export const kotlinTarget: CodegenTarget = {
  id: "firestore-kotlin",
  title: "Android (Kotlin)",
  language: "kotlin",
  kind: "document",
  summary: "Data classes with @DocumentId, @PropertyName and @ServerTimestamp, plus collection paths.",
  docsUrl: "https://firebase.google.com/docs/firestore/manage-data/add-data?platform=android#custom_objects",
  supportedDbTypes: ["firestore"],
  produces: { models: true, migrations: false },
  options: [{ key: "package", label: "Package", type: "text", default: "com.example.firestore" }, tableNamingOption("preserve", "collection")],
  generate: kotlinGenerate,
};

// ---- Swift -----------------------------------------------------------------------

const SWIFT_RESERVED = new Set([
  "associatedtype", "class", "deinit", "enum", "extension", "fileprivate", "func", "import", "init", "inout",
  "internal", "let", "open", "operator", "private", "protocol", "public", "rethrows", "static", "struct",
  "subscript", "typealias", "var", "break", "case", "continue", "default", "defer", "do", "else",
  "fallthrough", "for", "guard", "if", "in", "repeat", "return", "switch", "where", "while", "as", "Any",
  "catch", "false", "is", "nil", "super", "self", "Self", "throw", "throws", "true", "try", "id",
]);

const swiftString = (value: string) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

function swiftGenerate(ctx: CodegenContext): GeneratedFile[] {
  const schema = requireDocSchema(ctx);
  const embedded = embeddedTypes(schema, SWIFT_RESERVED);
  const names = new Map([...embedded.byFieldId].map(([id, t]) => [id, t.name]));
  const notes = new Set<string>();

  const sType = (field: DocField, type: DocField["type"] | undefined): string | null => {
    switch (type) {
      case "string": return "String";
      case "int":
      case "long": return "Int";
      case "double":
      case "decimal": return "Double";
      case "bool": return "Bool";
      case "timestamp":
      case "date": return "Timestamp";
      case "geo": return "GeoPoint";
      case "reference": return "DocumentReference";
      case "binary": return "Data";
      case "object": return isEmbedded(field) ? names.get(field.id) ?? null : null;
      default: return null;
    }
  };

  const structFor = (name: string, doc: string, fields: readonly DocField[], withId: boolean): string => {
    const used = new Set<string>(withId ? ["id"] : []);
    const props: string[] = withId ? ["  @DocumentID var id: String?"] : [];
    const keys: string[] = withId ? ["    case id"] : [];
    let renamed = false;
    for (const field of fields) {
      const base = field.type === "array" ? sType(field, field.itemType) : sType(field, field.type);
      if (!base) {
        notes.add(`Fields without a Codable Swift type (untyped maps, vectors, null) were left out of the structs: ${field.path} and similar. Read them from \`snapshot.data()\`.`);
        props.push(`  // ${field.name}: ${field.rawType} has no Codable type here; read it from snapshot.data().`);
        continue;
      }
      let prop = toCamelCase(field.name) || "field";
      if (/^[0-9]/.test(prop)) prop = `f${prop}`;
      prop = uniqueName(prop, used);
      const ident = SWIFT_RESERVED.has(prop) ? `\`${prop}\`` : prop;
      const target = refTarget(schema, field);
      const docs = [field.comment, target ? `References ${target.path}.` : undefined, field.enumValues.length ? `One of: ${field.enumValues.join(", ")}.` : undefined].filter(Boolean);
      if (docs.length) props.push(`  /// ${docs.join(" ").replace(/\n/g, " ")}`);
      if (field.type === "array") props.push(`  var ${ident}: [${base}]${field.required ? "" : "?"}`);
      else if (isTimestampLike(field) && base === "Timestamp") props.push(`  @ServerTimestamp var ${ident}: Timestamp?`);
      else props.push(`  var ${ident}: ${base}${field.required ? "" : "?"}`);
      if (prop !== field.name) renamed = true;
      keys.push(prop === field.name ? `    case ${ident}` : `    case ${ident} = ${swiftString(field.name)}`);
    }
    const codingKeys = renamed ? ["", "  enum CodingKeys: String, CodingKey {", ...keys, "  }"] : [];
    return [`/// ${doc}`, `struct ${name}: Codable${withId ? ", Identifiable" : ""} {`, ...props, ...codingKeys, "}"].join("\n");
  };

  const structs: string[] = [];
  for (const collection of schema.collections) {
    for (const type of embedded.ofCollection.get(collection.id) ?? []) {
      structs.push(structFor(type.name, `A map in ${collection.path}: ${type.field.path}.`, type.field.children, false));
    }
    structs.push(structFor(collection.modelName, `A document in ${collection.path}.${collection.comment ? ` ${collection.comment.replace(/\n/g, " ")}` : ""}`, collection.fields, true));
  }
  const paths = schema.collections.map((c) => {
    const { params, parts } = pathParts(schema, c);
    const fn = toCamelCase(c.name) || toCamelCase(c.modelName);
    const ident = SWIFT_RESERVED.has(fn) ? `\`${fn}\`` : fn;
    const template = parts.map((p) => ("text" in p ? p.text.replace(/\\/g, "\\\\").replace(/"/g, '\\"') : `\\(${p.param})`)).join("/");
    return params.length
      ? `  static func ${ident}(${params.map((p) => `${p}: String`).join(", ")}) -> String { "${template}" }`
      : `  static let ${ident} = "${template}"`;
  });
  const content = [
    `// ${schema.name}: Firestore models. Generated by ThothBlueprint.`,
    "",
    "import FirebaseFirestore",
    "",
    structs.join("\n\n"),
    "",
    "/// Collection paths, for db.collection(...).",
    "enum FirestorePaths {",
    ...paths,
    "}",
    "",
  ].join("\n");
  const files: GeneratedFile[] = [];
  if (ctx.options.models) files.push({ path: "Sources/Models/FirestoreModels.swift", content });
  files.push(
    docReadmeFile(swiftTarget, ctx, {
      steps: [
        "Add Firebase with Swift Package Manager and link the `FirebaseFirestore` product (Firebase 10.17 or later; the Codable support is built in).",
        "Copy `FirestoreModels.swift` into your target.",
        "Read and write with `document.data(as: User.self)` and `collection.addDocument(from: user)`.",
      ],
      notes: [
        "Optional fields are Swift optionals; `@DocumentID` fills `id` from the document path.",
        "Timestamp fields named createdAt / updatedAt are `@ServerTimestamp`.",
        ...notes,
      ],
    }),
  );
  return files;
}

export const swiftTarget: CodegenTarget = {
  id: "firestore-swift",
  title: "iOS (Swift)",
  language: "swift",
  kind: "document",
  summary: "Codable structs with @DocumentID, CodingKeys and collection paths.",
  docsUrl: "https://firebase.google.com/docs/firestore/solutions/swift-codable-data-mapping",
  supportedDbTypes: ["firestore"],
  produces: { models: true, migrations: false },
  options: [tableNamingOption("preserve", "collection")],
  generate: swiftGenerate,
};

// ---- Python ----------------------------------------------------------------------

const pyString = (value: string) => JSON.stringify(value);

function pythonGenerate(ctx: CodegenContext): GeneratedFile[] {
  const schema = requireDocSchema(ctx);
  const embedded = embeddedTypes(schema, PYTHON_RESERVED);
  const names = new Map([...embedded.byFieldId].map(([id, t]) => [id, t.name]));
  const imports = new Set<string>();

  interface PyConv {
    type: string;
    read: (v: string) => string;
    write: (x: string) => string;
  }
  const same = (x: string) => x;
  const conv = (field: DocField, type: DocField["type"] | undefined): PyConv => {
    switch (type) {
      case "string": return { type: "str", read: same, write: same };
      case "int":
      case "long": return { type: "int", read: same, write: same };
      case "double":
      case "decimal": return { type: "float", read: (v) => `float(${v})`, write: same };
      case "bool": return { type: "bool", read: same, write: same };
      case "timestamp":
      case "date": imports.add("from datetime import datetime"); return { type: "datetime", read: same, write: same };
      case "geo": imports.add("GeoPoint"); return { type: "GeoPoint", read: same, write: same };
      case "reference": imports.add("DocumentReference"); return { type: "DocumentReference", read: same, write: same };
      case "binary": return { type: "bytes", read: same, write: same };
      case "vector": imports.add("from google.cloud.firestore_v1.vector import Vector"); return { type: "Vector", read: same, write: same };
      case "object": {
        const name = isEmbedded(field) ? names.get(field.id) : undefined;
        if (name) return { type: name, read: (v) => `${name}.from_dict(${v})`, write: (x) => `${x}.to_dict()` };
        return { type: "dict[str, Any]", read: (v) => `dict(${v})`, write: same };
      }
      default: return { type: "Any", read: same, write: same };
    }
  };

  const classFor = (name: string, doc: string, fields: readonly DocField[], collection: DocCollection | null): string => {
    const used = new Set<string>(collection ? ["id"] : []);
    const rows = fields.map((field) => {
      let attr = toSnakeCase(field.name) || "field";
      if (/^[0-9]/.test(attr)) attr = `f_${attr}`;
      if (PYTHON_RESERVED.has(attr)) attr = `${attr}_`;
      attr = uniqueName(attr, used);
      const list = field.type === "array";
      const c = conv(field, list ? field.itemType : field.type);
      const def = field.default && !list && ["str", "int", "float", "bool"].includes(c.type)
        ? field.default.kind === "string" ? pyString(field.default.value) : field.default.kind === "boolean" ? (field.default.value ? "True" : "False") : String(field.default.value)
        : undefined;
      const optional = !field.required && !def && !list;
      const annotation = list ? `list[${c.type}]` : optional ? `Optional[${c.type}]` : c.type;
      const initDefault = list ? (field.required ? undefined : "field(default_factory=list)") : def ?? (optional ? "None" : undefined);
      return { field, attr, list, c, optional, annotation, initDefault };
    });
    // Dataclass fields without defaults must come first.
    const ordered = [...rows.filter((r) => r.initDefault === undefined), ...rows.filter((r) => r.initDefault !== undefined)];
    if (rows.some((r) => r.list && r.initDefault)) imports.add("field");
    const lines = [`@dataclass`, `class ${name}:`, `    """${doc.replace(/"""/g, "'''")}"""`, ""];
    for (const r of ordered) {
      const target = refTarget(schema, r.field);
      const comment = [r.field.comment, target ? `references ${target.path}` : undefined, r.field.enumValues.length ? `one of: ${r.field.enumValues.join(", ")}` : undefined].filter(Boolean).join("; ");
      lines.push(`    ${r.attr}: ${r.annotation}${r.initDefault ? ` = ${r.initDefault}` : ""}${comment ? `  # ${comment.replace(/\n/g, " ")}` : ""}`);
    }
    if (collection) lines.push("    id: Optional[str] = None  # document id: part of the path, not a stored field");
    if (!rows.length && !collection) lines.push("    pass");
    // from_dict
    lines.push("", "    @classmethod", `    def from_dict(cls, data: dict[str, Any]${collection ? ", id: Optional[str] = None" : ""}) -> ${name}:`, "        return cls(");
    for (const r of rows) {
      const key = pyString(r.field.name);
      let expr: string;
      if (r.list) expr = `[${r.c.read("item")} for item in data.get(${key}) or []]`;
      else if (r.optional) expr = r.c.read === same ? `data.get(${key})` : `${r.c.read(`data[${key}]`)} if data.get(${key}) is not None else None`;
      else if (r.initDefault !== undefined) expr = `${r.c.read(`data.get(${key}, ${r.initDefault})`)}`;
      else expr = r.c.read(`data[${key}]`);
      lines.push(`            ${r.attr}=${expr},`);
    }
    if (collection) lines.push("            id=id,");
    lines.push("        )");
    if (collection) {
      lines.push("", "    @classmethod", `    def from_snapshot(cls, snapshot: Any) -> ${name}:`, '        """Builds the model from a DocumentSnapshot."""', "        return cls.from_dict(snapshot.to_dict() or {}, id=snapshot.id)");
    }
    // to_dict
    lines.push("", "    def to_dict(self) -> dict[str, Any]:", "        out: dict[str, Any] = {}");
    for (const r of rows) {
      const key = pyString(r.field.name);
      const value = `self.${r.attr}`;
      if (r.list) lines.push(`        out[${key}] = ${r.c.write === same ? `list(${value})` : `[${r.c.write("item")} for item in ${value}]`}`);
      else if (r.optional) lines.push(`        if ${value} is not None:`, `            out[${key}] = ${r.c.write(value)}`);
      else lines.push(`        out[${key}] = ${r.c.write(value)}`);
    }
    lines.push("        return out");
    return lines.join("\n");
  };

  const classes: string[] = [];
  for (const collection of schema.collections) {
    for (const type of embedded.ofCollection.get(collection.id) ?? []) {
      classes.push(classFor(type.name, `A map in ${collection.path}: ${type.field.path}.`, type.field.children, null));
    }
    classes.push(classFor(collection.modelName, `A document in ${collection.path}.${collection.comment ? ` ${collection.comment.replace(/\n/g, " ")}` : ""}`, collection.fields, collection));
  }
  const paths = schema.collections.map((c) => {
    const { params, parts } = pathParts(schema, c);
    const fn = toSnakeCase(c.name) || toSnakeCase(c.modelName);
    const pyParams = params.map((p) => toSnakeCase(p) || p);
    const template = parts.map((p) => ("text" in p ? p.text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[{}]/g, (m) => m + m) : `{${toSnakeCase(p.param) || p.param}}`)).join("/");
    return params.length
      ? `def ${fn}_path(${pyParams.map((p) => `${p}: str`).join(", ")}) -> str:\n    return f"${template}"`
      : `${fn.toUpperCase()}_PATH = "${template.replace(/\{\{/g, "{").replace(/\}\}/g, "}")}"`;
  });
  const fsImports = ["GeoPoint", "DocumentReference"].filter((n) => imports.has(n));
  const content = [
    `"""${schema.name}: Firestore models. Generated by ThothBlueprint."""`,
    "",
    "from __future__ import annotations",
    "",
    `from dataclasses import dataclass${imports.has("field") ? ", field" : ""}`,
    ...(imports.has("from datetime import datetime") ? ["from datetime import datetime"] : []),
    "from typing import Any, Optional",
    "",
    ...(fsImports.length ? [`from google.cloud.firestore import ${fsImports.sort().join(", ")}`] : []),
    ...(imports.has("from google.cloud.firestore_v1.vector import Vector") ? ["from google.cloud.firestore_v1.vector import Vector"] : []),
    "",
    "",
    classes.join("\n\n\n"),
    "",
    "",
    "# Collection paths, for db.collection(...).",
    paths.join("\n\n\n"),
    "",
  ].join("\n").replace(/\n{4,}/g, "\n\n\n");
  const files: GeneratedFile[] = [];
  if (ctx.options.models) files.push({ path: "firestore_models.py", content });
  files.push(
    docReadmeFile(pythonTarget, ctx, {
      steps: [
        "Install the client: `pip install google-cloud-firestore` (or `firebase-admin`, which includes it).",
        "Copy `firestore_models.py` into your package (Python 3.9 or later).",
        "Write with `db.collection(USERS_PATH).add(user.to_dict())` and read with `User.from_snapshot(doc)`.",
      ],
      notes: ["Timestamps come back as `datetime` (DatetimeWithNanoseconds); optional fields are left out of `to_dict()` when None."],
    }),
  );
  return files;
}

export const pythonTarget: CodegenTarget = {
  id: "firestore-python",
  title: "Python (google-cloud-firestore)",
  language: "python",
  kind: "document",
  summary: "Dataclasses with from_dict / to_dict and collection path helpers.",
  docsUrl: "https://cloud.google.com/python/docs/reference/firestore/latest",
  supportedDbTypes: ["firestore"],
  produces: { models: true, migrations: false },
  options: [tableNamingOption("preserve", "collection")],
  generate: pythonGenerate,
};
