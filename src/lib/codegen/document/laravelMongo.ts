import { PHP_RESERVED_CLASS, toCamelCase, toPascalCase, toSnakeCase, uniqueName } from "../core/naming";
import { optionString, requireDocSchema, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { sq } from "../core/text";
import { type GeneratedFile } from "../core/types";
import { embeddedTypes, incomingReferences, refTarget } from "./common";
import { docReadmeFile } from "./readme";
import { type DocField, isEmbedded } from "./schema";

/** Laravel cast for a field, or null when the value is stored natively (strings, arrays, maps). */
function castOf(field: DocField): string | null {
  if (field.ref?.isKey && !field.ref.many) return null; // set below from the target key
  switch (field.type) {
    case "int":
    case "long":
      return "'integer'";
    case "double":
      return "'float'";
    case "bool":
      return "'boolean'";
    case "date":
    case "timestamp":
      return "'datetime'";
    default:
      return null;
  }
}

const methodName = (name: string, used: Set<string>) => {
  let base = toCamelCase(name) || "relation";
  if (/^[0-9]/.test(base)) base = `r${base}`;
  if (PHP_RESERVED_CLASS.has(base.toLowerCase())) base = `${base}Relation`;
  return uniqueName(base, used);
};

function phpLiteral(value: string | number | boolean): string {
  if (typeof value === "string") return sq(value);
  return String(value);
}

interface ModelParts {
  uses: Set<string>;
  methods: string[];
}

function relationMethod(parts: ModelParts, name: string, returnType: string, body: string, doc?: string): void {
  parts.uses.add(`MongoDB\\Laravel\\Relations\\${returnType}`);
  parts.methods.push(
    [
      ...(doc ? ["    /**", ...doc.split("\n").map((l) => `     * ${l}`), "     */"] : []),
      `    public function ${name}(): ${returnType}`,
      "    {",
      `        return ${body};`,
      "    }",
    ].join("\n"),
  );
}

function modelClass(
  namespace: string,
  className: string,
  doc: string[],
  props: string[],
  parts: ModelParts,
): string {
  const uses = [...parts.uses].sort();
  return [
    "<?php",
    "",
    `namespace ${namespace};`,
    "",
    ...uses.map((u) => `use ${u};`),
    "",
    "/**",
    ...doc.map((l) => ` * ${l}`),
    " */",
    `class ${className} extends Model`,
    "{",
    props.join("\n\n"),
    ...(parts.methods.length ? ["", parts.methods.join("\n\n")] : []),
    "}",
    "",
  ].join("\n");
}

function arrayProp(name: string, entries: readonly string[]): string {
  if (entries.length === 0) return `    protected $${name} = [];`;
  return [`    protected $${name} = [`, ...entries.map((e) => `        ${e},`), "    ];"].join("\n");
}

function generate(ctx: CodegenContext): GeneratedFile[] {
  const schema = requireDocSchema(ctx);
  const namespace = optionString(ctx, "namespace", "App\\Models").replace(/\\+$/, "") || "App\\Models";
  const folder = namespace.replace(/^App\\?/, "app/").replace(/\\/g, "/").replace(/\/$/, "") || "app/Models";
  const embedded = embeddedTypes(schema, PHP_RESERVED_CLASS);
  const incoming = incomingReferences(schema);
  const files: GeneratedFile[] = [];
  const notes = new Set<string>();

  const embedMethods = (parts: ModelParts, fields: readonly DocField[], used: Set<string>) => {
    for (const field of fields) {
      if (!isEmbedded(field)) continue;
      const type = embedded.byFieldId.get(field.id);
      if (!type) continue;
      const many = field.type === "array";
      relationMethod(parts, methodName(field.name, used), many ? "EmbedsMany" : "EmbedsOne", `$this->${many ? "embedsMany" : "embedsOne"}(${type.name}::class, ${sq(field.name)})`);
    }
  };

  const castsFor = (parts: ModelParts, fields: readonly DocField[]): string[] => {
    const casts: string[] = [];
    for (const field of fields) {
      if (isEmbedded(field)) continue;
      const target = refTarget(schema, field);
      if (target && field.ref?.isKey && target.key.type === "objectId") {
        if (field.type === "array") continue; // arrays of ObjectIds are stored as they are
        parts.uses.add("MongoDB\\Laravel\\Eloquent\\Casts\\ObjectId");
        casts.push(`${sq(field.name)} => ObjectId::class`);
        continue;
      }
      const cast = castOf(field);
      if (cast) casts.push(`${sq(field.name)} => ${cast}`);
      if (field.type === "decimal") notes.add("Decimal128 fields have no cast: they read as `MongoDB\\BSON\\Decimal128`. Add a custom cast if you need numbers or strings.");
    }
    return casts;
  };

  const props = (fields: readonly DocField[], casts: string[]): string[] => {
    const fillable = fields.map((f) => sq(f.name));
    const defaults = fields.filter((f) => f.default).map((f) => `${sq(f.name)} => ${phpLiteral(f.default!.value)}`);
    return [
      arrayProp("fillable", fillable),
      ...(defaults.length ? [arrayProp("attributes", defaults)] : []),
      ...(casts.length ? [arrayProp("casts", casts)] : []),
    ];
  };

  if (ctx.options.models) {
    schema.collections.forEach((collection, i) => {
      ctx.progress?.("Writing models", i + 1, schema.collections.length);
      const parts: ModelParts = { uses: new Set(["MongoDB\\Laravel\\Eloquent\\Model"]), methods: [] };
      const used = new Set<string>(collection.fields.filter((f) => !isEmbedded(f)).map((f) => toCamelCase(f.name)));
      embedMethods(parts, collection.fields, used);

      // References held by this collection.
      for (const field of collection.fields) {
        const target = refTarget(schema, field);
        if (!target || !field.ref) continue;
        const stem = field.name.replace(/(_ids|Ids|IDs)$/, "s").replace(/(_id|Id|ID)$/, "");
        const name = methodName(stem && stem !== field.name ? stem : `${field.name}Ref`, used);
        if (field.ref.many) {
          const foreignPivot = `${toSnakeCase(collection.modelName)}_ids`;
          relationMethod(
            parts,
            name,
            "BelongsToMany",
            `$this->belongsToMany(${target.modelName}::class, null, ${sq(foreignPivot)}, ${sq(field.name)})`,
            `Ids of ${target.name} are kept in "${field.name}".\nThe inverse side, if you add one, keeps this collection's ids in "${foreignPivot}" on ${target.modelName}.`,
          );
        } else {
          const ownerKey = field.ref.isKey ? "" : `, ${sq(field.ref.field)}`;
          relationMethod(parts, name, "BelongsTo", `$this->belongsTo(${target.modelName}::class, ${sq(field.name)}${ownerKey})`);
        }
      }
      // The other side of single references pointing here.
      for (const { from, field } of incoming.get(collection.id) ?? []) {
        if (!field.ref || field.ref.many) continue;
        // A self reference (users.managerId) gets "managerOf" rather than another "users".
        const stem = field.name.replace(/(_id|Id|ID)$/, "");
        const base = from.id === collection.id ? `${toCamelCase(stem) || "related"}Of` : toCamelCase(from.name) || "related";
        const name = methodName(used.has(base) ? `${base}By${toPascalCase(field.name)}` : base, used);
        const localKey = field.ref.isKey ? "" : `, ${sq(field.ref.field)}`;
        relationMethod(parts, name, "HasMany", `$this->hasMany(${from.modelName}::class, ${sq(field.name)}${localKey})`);
      }

      const keyProps: string[] = [];
      if (collection.key.type !== "objectId") {
        keyProps.push("    public $incrementing = false;", `    protected $keyType = ${collection.key.type === "int" || collection.key.type === "long" ? "'int'" : "'string'"};`);
      }
      const casts = castsFor(parts, collection.fields.filter((f) => !isEmbedded(f)));
      const doc = [`The "${collection.name}" collection.`, ...(collection.comment ? ["", collection.comment] : [])];
      const classProps = [
        "    protected $connection = 'mongodb';",
        `    protected $table = ${sq(collection.name)};`,
        ...keyProps,
        ...props(collection.fields.filter((f) => !isEmbedded(f)), casts),
      ];
      files.push({ path: `${folder}/${collection.modelName}.php`, content: modelClass(namespace, collection.modelName, doc, classProps, parts) });

      // One model class per embedded document type, without a collection of its own.
      for (const type of embedded.ofCollection.get(collection.id) ?? []) {
        const subParts: ModelParts = { uses: new Set(["MongoDB\\Laravel\\Eloquent\\Model"]), methods: [] };
        const subUsed = new Set<string>(type.field.children.filter((f) => !isEmbedded(f)).map((f) => toCamelCase(f.name)));
        embedMethods(subParts, type.field.children, subUsed);
        const subCasts = castsFor(subParts, type.field.children.filter((f) => !isEmbedded(f)));
        const subProps = props(type.field.children.filter((f) => !isEmbedded(f)), subCasts);
        files.push({
          path: `${folder}/${type.name}.php`,
          content: modelClass(namespace, type.name, [`Embedded in ${collection.name}.${type.field.path}${type.field.type === "array" ? "[]" : ""}.`], subProps, subParts),
        });
      }
    });
  }

  if (ctx.options.migrations) {
    const blocks = schema.collections.map((collection) => {
      const lines: string[] = [];
      walkUnique(collection.fields, (field) => lines.push(`            $collection->unique(${sq(field.path)});`));
      for (const index of collection.indexes) {
        const keys = index.keys.map((k) => `${sq(k.path)} => ${k.order}`).join(", ");
        lines.push(`            $collection->${index.unique ? "unique" : "index"}([${keys}], ${sq(index.name)});`);
      }
      return [
        `        Schema::connection('mongodb')->create(${sq(collection.name)}, function (Blueprint $collection) {`,
        ...(lines.length ? lines : ["            // No indexes besides _id."]),
        "        });",
      ].join("\n");
    });
    const drops = schema.collections.map((c) => `        Schema::connection('mongodb')->dropIfExists(${sq(c.name)});`).reverse();
    const stamp = ctx.now.toISOString().slice(0, 10).replace(/-/g, "_");
    files.push({
      path: `database/migrations/${stamp}_000000_create_mongodb_collections.php`,
      content: [
        "<?php",
        "",
        "use Illuminate\\Database\\Migrations\\Migration;",
        "use Illuminate\\Support\\Facades\\Schema;",
        "use MongoDB\\Laravel\\Schema\\Blueprint;",
        "",
        "return new class extends Migration",
        "{",
        "    protected $connection = 'mongodb';",
        "",
        "    public function up(): void",
        "    {",
        blocks.join("\n\n"),
        "    }",
        "",
        "    public function down(): void",
        "    {",
        drops.join("\n"),
        "    }",
        "};",
        "",
      ].join("\n"),
    });
  }

  files.push(
    docReadmeFile(laravelMongoTarget, ctx, {
      steps: [
        "Install the package: `composer require mongodb/laravel-mongodb` (needs the `mongodb` PHP extension).",
        "Add a `mongodb` connection to `config/database.php` (driver `mongodb`, `dsn` and `database`).",
        `Copy \`${folder}\` into your app${ctx.options.migrations ? " and the migration into `database/migrations`, then run `php artisan migrate`" : ""}.`,
      ],
      notes: [
        "Embedded objects are `embedsOne` / `embedsMany` relations with their own model class; read and write them through the relation.",
        "Single references are `belongsTo` with a `hasMany` back on the referenced model; arrays of ids are `belongsToMany`, which keeps the ids on this side.",
        ...notes,
      ],
    }),
  );
  return files;
}

/** Top-level and nested fields marked unique. */
function walkUnique(fields: readonly DocField[], visit: (field: DocField) => void): void {
  for (const field of fields) {
    if (field.unique) visit(field);
    walkUnique(field.children, visit);
  }
}

export const laravelMongoTarget: CodegenTarget = {
  id: "laravel-mongodb",
  title: "Laravel MongoDB",
  language: "php",
  kind: "document",
  summary: "Eloquent models for mongodb/laravel-mongodb with embeds, relations, casts and an index migration.",
  docsUrl: "https://www.mongodb.com/docs/drivers/php/laravel-mongodb/current/",
  supportedDbTypes: ["mongodb"],
  produces: { models: true, migrations: true },
  options: [
    { key: "namespace", label: "Model namespace", type: "text", default: "App\\Models" },
    tableNamingOption("preserve"),
  ],
  generate,
};

