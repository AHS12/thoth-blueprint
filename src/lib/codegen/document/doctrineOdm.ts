import { PHP_RESERVED_CLASS, toCamelCase, toPascalCase, uniqueName } from "../core/naming";
import { optionString, requireDocSchema, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { sq } from "../core/text";
import { type GeneratedFile } from "../core/types";
import { embeddedTypes, incomingReferences, refTarget } from "./common";
import { docReadmeFile } from "./readme";
import { type DocCollection, type DocField, type DocType, isEmbedded } from "./schema";

/** ODM mapping type and PHP type per field type. */
const TYPES: Partial<Record<DocType, [string, string]>> = {
  string: ["string", "string"],
  int: ["int", "int"],
  long: ["int", "int"],
  double: ["float", "float"],
  decimal: ["decimal128", "string"],
  bool: ["bool", "bool"],
  date: ["date_immutable", "\\DateTimeImmutable"],
  timestamp: ["timestamp", "int"],
  objectId: ["object_id", "string"],
  uuid: ["bin_uuid_rfc4122", "string"],
  binary: ["bin", "string"],
  geo: ["hash", "array"],
  object: ["hash", "array"],
  any: ["raw", "mixed"],
};

const PHP_VARS = new Set(["this"]);

function propName(name: string, used: Set<string>): string {
  let base = toCamelCase(name) || "field";
  if (/^[0-9]/.test(base)) base = `f${base}`;
  if (PHP_VARS.has(base)) base = `${base}Value`;
  return uniqueName(base, used);
}

interface Member {
  attribute: string;
  declaration: string;
  /** Initialized in the constructor (collections). */
  init?: string | undefined;
  accessors: string[];
}

function scalarAccessors(prop: string, phpType: string): string[] {
  const nullable = phpType === "mixed" ? "mixed" : `?${phpType}`;
  return [
    `    public function get${toPascalCase(prop)}(): ${nullable}\n    {\n        return $this->${prop};\n    }`,
    `    public function set${toPascalCase(prop)}(${nullable} $${prop}): static\n    {\n        $this->${prop} = $${prop};\n\n        return $this;\n    }`,
  ];
}

function collectionAccessors(prop: string): string[] {
  return [`    /** @return Collection<int, mixed> */\n    public function get${toPascalCase(prop)}(): Collection\n    {\n        return $this->${prop};\n    }`];
}

function nameArg(field: DocField, prop: string): string {
  return field.name === prop ? "" : `name: ${sq(field.name)}, `;
}

function generate(ctx: CodegenContext): GeneratedFile[] {
  const schema = requireDocSchema(ctx);
  const namespace = optionString(ctx, "namespace", "App\\Document").replace(/\\+$/, "") || "App\\Document";
  const folder = `src/${namespace.replace(/^App\\?/, "").replace(/\\/g, "/") || "Document"}`;
  const embedded = embeddedTypes(schema, PHP_RESERVED_CLASS);
  const incoming = incomingReferences(schema);
  const notes = new Set<string>();
  const files: GeneratedFile[] = [];
  /** Property name of each referencing field, for mappedBy on the other side. */
  const relationProps = new Map<string, string>();

  const fieldMembers = (owner: DocCollection, fields: readonly DocField[], used: Set<string>): Member[] => {
    const members: Member[] = [];
    for (const field of fields) {
      const target = refTarget(schema, field);
      if (target && field.ref?.isKey) {
        const stem = field.name.replace(/(_ids|Ids|IDs)$/, "s").replace(/(_id|Id|ID)$/, "");
        const prop = propName(stem && stem !== field.name ? stem : `${field.name}Ref`, used);
        relationProps.set(field.id, prop);
        if (field.ref.many) {
          members.push({
            attribute: `#[ODM\\ReferenceMany(targetDocument: ${target.modelName}::class, storeAs: 'id', name: ${sq(field.name)})]`,
            declaration: `private Collection $${prop};`,
            init: `$this->${prop} = new ArrayCollection();`,
            accessors: collectionAccessors(prop),
          });
        } else {
          members.push({
            attribute: `#[ODM\\ReferenceOne(targetDocument: ${target.modelName}::class, storeAs: 'id', name: ${sq(field.name)}${field.required ? "" : ", nullable: true"})]`,
            declaration: `private ?${target.modelName} $${prop} = null;`,
            accessors: scalarAccessors(prop, target.modelName),
          });
        }
        continue;
      }
      const prop = propName(field.name, used);
      if (isEmbedded(field)) {
        const type = embedded.byFieldId.get(field.id)?.name ?? "array";
        if (field.type === "array") {
          members.push({
            attribute: `#[ODM\\EmbedMany(${nameArg(field, prop)}targetDocument: ${type}::class)]`,
            declaration: `private Collection $${prop};`,
            init: `$this->${prop} = new ArrayCollection();`,
            accessors: collectionAccessors(prop),
          });
        } else {
          members.push({
            attribute: `#[ODM\\EmbedOne(${nameArg(field, prop)}targetDocument: ${type}::class)]`,
            declaration: `private ?${type} $${prop} = null;`,
            accessors: scalarAccessors(prop, type),
          });
        }
        continue;
      }
      if (target && field.ref && !field.ref.isKey) {
        notes.add(`${owner.name}.${field.path} references ${target.name}.${field.ref.field}; ODM references store ids, so it's a plain field. Query ${target.modelName} by ${field.ref.field} to resolve it.`);
      }
      const [odmType, phpType] = field.type === "array" ? ["collection", "array"] : TYPES[field.type] ?? ["raw", "mixed"];
      if (field.type === "decimal") notes.add("Decimal128 fields use ODM's `decimal128` type (doctrine/mongodb-odm 2.3 or later) and read as numeric strings.");
      const comment = [field.comment, field.enumValues.length ? `One of: ${field.enumValues.join(", ")}` : undefined].filter(Boolean).join(". ");
      members.push({
        attribute: `${comment ? `/** ${comment} */\n    ` : ""}#[ODM\\Field(${nameArg(field, prop)}type: ${sq(odmType)}${field.required ? "" : ", nullable: true"})]`,
        declaration: `private ${phpType === "mixed" ? "mixed" : `?${phpType}`} $${prop} = null;`,
        accessors: scalarAccessors(prop, phpType),
      });
    }
    return members;
  };

  const classFile = (className: string, classAttributes: string[], members: Member[], doc: string): GeneratedFile => {
    const usesCollections = members.some((m) => m.init);
    const inits = members.flatMap((m) => (m.init ? [`        ${m.init}`] : []));
    return {
      path: `${folder}/${className}.php`,
      content: [
        "<?php",
        "",
        `namespace ${namespace};`,
        "",
        ...(usesCollections ? ["use Doctrine\\Common\\Collections\\ArrayCollection;", "use Doctrine\\Common\\Collections\\Collection;"] : []),
        "use Doctrine\\ODM\\MongoDB\\Mapping\\Annotation as ODM;",
        "",
        `/** ${doc} */`,
        ...classAttributes,
        `class ${className}`,
        "{",
        members.map((m) => `    ${m.attribute}\n    ${m.declaration}`).join("\n\n"),
        ...(inits.length ? ["", "    public function __construct()", "    {", ...inits, "    }"] : []),
        ...(members.length ? ["", members.flatMap((m) => m.accessors).join("\n\n")] : []),
        "}",
        "",
      ].join("\n"),
    };
  };

  if (ctx.options.models) {
    // Pass 1: member lists, so the other side of a reference can name its mappedBy.
    const plans = schema.collections.map((collection) => {
      const used = new Set<string>(["id"]);
      return { collection, used, members: fieldMembers(collection, collection.fields, used) };
    });
    plans.forEach(({ collection, used, members }, i) => {
      ctx.progress?.("Writing documents", i + 1, schema.collections.length);
      for (const { from, field } of incoming.get(collection.id) ?? []) {
        const mappedBy = relationProps.get(field.id);
        if (!mappedBy || !field.ref?.isKey || field.ref.many) continue;
        const prop = propName(from.id === collection.id ? `${mappedBy}Of` : from.name, used);
        members.push({
          attribute: `#[ODM\\ReferenceMany(targetDocument: ${from.modelName}::class, mappedBy: ${sq(mappedBy)})]`,
          declaration: `private Collection $${prop};`,
          init: `$this->${prop} = new ArrayCollection();`,
          accessors: collectionAccessors(prop),
        });
      }
      const idAttr =
        collection.key.type === "uuid"
          ? "#[ODM\\Id(strategy: 'UUID')]"
          : collection.key.type === "string"
            ? "#[ODM\\Id(strategy: 'NONE', type: 'string')]"
            : collection.key.type === "int" || collection.key.type === "long"
              ? "#[ODM\\Id(strategy: 'NONE', type: 'int')]"
              : "#[ODM\\Id]";
      const idPhp = collection.key.type === "int" || collection.key.type === "long" ? "int" : "string";
      const idMember: Member = {
        attribute: idAttr,
        declaration: `private ?${idPhp} $id = null;`,
        accessors: [`    public function getId(): ?${idPhp}\n    {\n        return $this->id;\n    }`],
      };
      const indexAttrs = collection.indexes.map((index) => {
        const keys = index.keys.map((k) => `${sq(k.path)} => ${sq(k.order === -1 ? "desc" : "asc")}`).join(", ");
        return `#[ODM\\Index(keys: [${keys}], name: ${sq(index.name)}${index.unique ? ", unique: true" : ""})]`;
      });
      const uniqueAttrs: string[] = [];
      const walk = (fields: readonly DocField[]) => {
        for (const f of fields) {
          if (f.unique) uniqueAttrs.push(`#[ODM\\Index(keys: [${sq(f.path)} => 'asc'], unique: true)]`);
          walk(f.children);
        }
      };
      walk(collection.fields);
      files.push(
        classFile(
          collection.modelName,
          [`#[ODM\\Document(collection: ${sq(collection.name)})]`, ...indexAttrs, ...uniqueAttrs],
          [idMember, ...members],
          collection.comment ? `The "${collection.name}" collection. ${collection.comment.replace(/\*\//g, "* /")}` : `The "${collection.name}" collection.`,
        ),
      );
      for (const type of embedded.ofCollection.get(collection.id) ?? []) {
        const subMembers = fieldMembers(collection, type.field.children, new Set());
        files.push(classFile(type.name, ["#[ODM\\EmbeddedDocument]"], subMembers, `Embedded in ${collection.name}.${type.field.path}.`));
      }
    });
  }

  files.push(
    docReadmeFile(doctrineOdmTarget, ctx, {
      steps: [
        "Install the ODM: `composer require doctrine/mongodb-odm` (Symfony: `doctrine/mongodb-odm-bundle`).",
        `Copy \`${folder}\` into your project and register \`${namespace}\` as an attribute mapping directory.`,
        "Create the collections and indexes: `bin/console doctrine:mongodb:schema:create` (or `$dm->getSchemaManager()->ensureIndexes()`).",
      ],
      notes: [
        "Embedded objects are `#[ODM\\EmbeddedDocument]` classes; references store the target's id (`storeAs: 'id'`).",
        "Every single reference gets a `mappedBy` collection on the referenced document.",
        ...notes,
      ],
    }),
  );
  return files;
}

export const doctrineOdmTarget: CodegenTarget = {
  id: "doctrine-odm",
  title: "Doctrine MongoDB ODM",
  language: "php",
  kind: "document",
  summary: "Documents and embedded documents with PHP attributes, references and indexes.",
  docsUrl: "https://www.doctrine-project.org/projects/doctrine-mongodb-odm/en/latest/index.html",
  supportedDbTypes: ["mongodb"],
  produces: { models: true, migrations: false },
  options: [
    { key: "namespace", label: "Document namespace", type: "text", default: "App\\Document" },
    tableNamingOption("preserve", "collection"),
  ],
  generate,
};
