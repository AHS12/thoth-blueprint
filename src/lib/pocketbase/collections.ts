import { tableColors } from "@/lib/colors";
import { colors } from "@/lib/constants";
import { POCKETBASE_ID_OPTIONS } from "@/lib/dialects";
import { deriveReferenceEdges, primaryKeyColumn } from "@/lib/document/references";
import { organizeTablesByRelationships } from "@/lib/layout-algorithms";
import {
  type AppNode,
  type Column,
  type Diagram,
  type Index,
  type PocketBaseCollectionMeta,
  type PocketBaseCollectionType,
  type PocketBaseRules,
} from "@/lib/types";
import { i18n } from "@/i18n";

/**
 * PocketBase collections JSON (Admin UI → Settings → Export collections, or the
 * `items` of `GET /api/collections`), v0.23 and later. Older exports (`schema`
 * with an `options` object per field) are converted on the way in.
 *
 * The round trip keeps PocketBase's own collection and field ids, because its
 * import matches by id: a re-imported export updates collections instead of
 * dropping and recreating them. Settings the diagram doesn't draw are kept in
 * `pocketbase.options` and written back unchanged.
 */

export type PbField = Record<string, unknown> & { id?: string; name: string; type: string };

export type PbCollection = Record<string, unknown> & {
  id?: string;
  name: string;
  type?: string;
  fields: PbField[];
  indexes?: string[];
};

/** Keys of a field the diagram stores in its own properties. */
const MAPPED_FIELD_KEYS = new Set(["id", "name", "type", "required", "collectionId"]);
const RULE_KEYS = ["listRule", "viewRule", "createRule", "updateRule", "deleteRule", "authRule", "manageRule"] as const;
/** Keys of a collection the diagram stores in its own properties. */
const MAPPED_COLLECTION_KEYS = new Set<string>(["id", "name", "type", "system", "fields", "indexes", "viewQuery", "schema", "created", "updated", ...RULE_KEYS]);

/** Options every field type has. */
const COMMON_FIELD_OPTIONS: Record<string, unknown> = { hidden: false, presentable: false, system: false };

/** Each field type's options and their defaults, as PocketBase writes them for a new field. */
export const POCKETBASE_FIELD_DEFAULTS: Record<string, Record<string, unknown>> = {
  text: { autogeneratePattern: "", max: 0, min: 0, pattern: "", primaryKey: false },
  editor: { convertURLs: false, maxSize: 0 },
  number: { max: null, min: null, onlyInt: false },
  bool: {},
  email: { exceptDomains: null, onlyDomains: null },
  url: { exceptDomains: null, onlyDomains: null },
  date: { max: "", min: "" },
  autodate: { onCreate: true, onUpdate: false },
  select: { maxSelect: 1, values: [] },
  file: { maxSelect: 1, maxSize: 0, mimeTypes: [], protected: false, thumbs: [] },
  relation: { cascadeDelete: false, maxSelect: 1, minSelect: 0 },
  json: { maxSize: 0 },
  geoPoint: {},
  password: { cost: 0, max: 0, min: 8, pattern: "" },
};

/** Fields every auth collection has; PocketBase won't let them be renamed or removed. */
export const POCKETBASE_AUTH_FIELDS: readonly { name: string; type: string; required: boolean; options: Record<string, unknown> }[] = [
  { name: "password", type: "password", required: true, options: { cost: 0, hidden: true, max: 0, min: 8, pattern: "", presentable: false, system: true } },
  { name: "tokenKey", type: "text", required: true, options: { autogeneratePattern: "[a-zA-Z0-9]{50}", hidden: true, max: 60, min: 30, pattern: "", presentable: false, primaryKey: false, system: true } },
  { name: "email", type: "email", required: true, options: { exceptDomains: null, hidden: false, onlyDomains: null, presentable: false, system: true } },
  { name: "emailVisibility", type: "bool", required: false, options: { hidden: false, presentable: false, system: true } },
  { name: "verified", type: "bool", required: false, options: { hidden: false, presentable: false, system: true } },
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const omit = (source: Record<string, unknown>, keys: ReadonlySet<string>) =>
  Object.fromEntries(Object.entries(source).filter(([key]) => !keys.has(key)));

/** Deterministic 10-digit number from a string, so a field keeps one generated id across exports. */
function stableDigits(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return String(hash).padStart(10, "0");
}

const ruleValue = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** Converts a pre-0.23 collection (`schema`, field `options`) to the current shape. */
function upgradeLegacyCollection(raw: Record<string, unknown>): Record<string, unknown> {
  if (Array.isArray(raw.fields) || !Array.isArray(raw.schema)) return raw;
  const fields: PbField[] = [];
  const hasField = (name: string) => (raw.schema as unknown[]).some((f) => isRecord(f) && f.name === name);
  fields.push({ id: "text3208210256", name: "id", type: "text", required: true, ...POCKETBASE_ID_OPTIONS });
  if (raw.type === "auth") {
    for (const field of POCKETBASE_AUTH_FIELDS) {
      if (!hasField(field.name)) fields.push({ name: field.name, type: field.type, required: field.required, ...field.options });
    }
  }
  for (const item of raw.schema as unknown[]) {
    if (!isRecord(item)) continue;
    const { options, ...rest } = item;
    const flat: Record<string, unknown> = { ...rest, ...(isRecord(options) ? options : {}) };
    // v0.22 relation and select fields used maxSelect null for "no limit".
    if ((flat.type === "relation" || flat.type === "select" || flat.type === "file") && flat.maxSelect == null) flat.maxSelect = 999;
    fields.push(flat as PbField);
  }
  if (raw.type !== "view") {
    if (!hasField("created")) fields.push({ name: "created", type: "autodate", onCreate: true, onUpdate: false, hidden: false, presentable: false, system: false });
    if (!hasField("updated")) fields.push({ name: "updated", type: "autodate", onCreate: true, onUpdate: true, hidden: false, presentable: false, system: false });
  }
  const options = isRecord(raw.options) ? raw.options : {};
  const { schema: _schema, options: _options, ...rest } = raw;
  void _schema;
  void _options;
  return { ...rest, ...(raw.type === "view" ? { viewQuery: options.query } : {}), fields };
}

/**
 * Reads collections from pasted or uploaded text. Accepts the export array, an
 * API list response (`{ items: [...] }`) or a single collection.
 */
export function parsePocketBaseCollections(text: string): { collections: PbCollection[]; legacy: boolean } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(i18n.t("io:sourceErrors.invalidJson", { error: error instanceof Error ? error.message : String(error) }));
  }
  const list = Array.isArray(parsed) ? parsed : isRecord(parsed) && Array.isArray(parsed.items) ? parsed.items : isRecord(parsed) ? [parsed] : [];
  let legacy = false;
  const collections: PbCollection[] = [];
  for (const item of list as unknown[]) {
    if (!isRecord(item) || typeof item.name !== "string") continue;
    if (!Array.isArray(item.fields) && Array.isArray(item.schema)) legacy = true;
    const upgraded = upgradeLegacyCollection(item);
    if (!Array.isArray(upgraded.fields)) continue;
    const fields = (upgraded.fields as unknown[]).filter(
      (f): f is PbField => isRecord(f) && typeof f.name === "string" && typeof f.type === "string",
    );
    collections.push({ ...upgraded, name: item.name, fields } as PbCollection);
  }
  if (collections.length === 0) {
    throw new Error(i18n.t("io:sourceErrors.noPocketBaseCollections"));
  }
  return { collections, legacy };
}

const unquote = (identifier: string) => identifier.trim().replace(/^[`"'[]|[`"'\]]$/g, "");

/** `CREATE [UNIQUE] INDEX name ON table (a, b)` over plain columns; anything else stays raw SQL. */
function parseIndexSql(sql: string): { name: string; unique: boolean; columns: string[] } | null {
  const match = /^\s*CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"[]?[\w]+[`"\]]?)\s+ON\s+[`"[]?\w+[`"\]]?\s*\(([^()]*)\)\s*;?\s*$/i.exec(sql);
  if (!match) return null;
  const columns = (match[3] ?? "").split(",").map((part) => part.trim());
  if (columns.some((part) => !/^[`"[]?\w+[`"\]]?(\s+ASC)?$/i.test(part))) return null;
  return {
    name: unquote(match[2] ?? ""),
    unique: !!match[1],
    columns: columns.map((part) => unquote(part.replace(/\s+ASC$/i, ""))),
  };
}

function fieldToColumn(field: PbField, columnId: string): Column {
  const options = omit(field, MAPPED_FIELD_KEYS);
  const column: Column = {
    id: columnId,
    name: field.name,
    type: field.type,
    nullable: field.required !== true,
    pocketbase: { ...(typeof field.id === "string" ? { id: field.id } : {}), type: field.type, options },
  };
  if (options.primaryKey === true) column.pk = true;
  return column;
}

/** Builds diagram data from collections, with relation fields pointing at their collections. */
export function pocketBaseToDiagramData(collections: readonly PbCollection[]): { data: Diagram["data"]; relations: number; rawIndexes: number } {
  const stamp = Date.now();
  const nodeIdByPbId = new Map<string, string>();
  const nodeIdByName = new Map<string, string>();
  let rawIndexCount = 0;

  const nodes: AppNode[] = collections.map((collection, i) => {
    const nodeId = `${collection.name}-${stamp}-${i}`;
    if (typeof collection.id === "string") nodeIdByPbId.set(collection.id, nodeId);
    nodeIdByName.set(collection.name, nodeId);

    const columns = collection.fields.map((field, j) => fieldToColumn(field, `col_${stamp}_${i}_${j}`));
    const columnByName = new Map(columns.map((c) => [c.name.toLowerCase(), c]));

    const indices: Index[] = [];
    const rawIndexes: string[] = [];
    for (const sql of collection.indexes ?? []) {
      if (typeof sql !== "string") continue;
      const parsed = parseIndexSql(sql);
      const ids = parsed?.columns.map((name) => columnByName.get(name.toLowerCase())?.id);
      if (parsed && ids && ids.every((id): id is string => !!id)) {
        indices.push({ id: `idx_${stamp}_${i}_${indices.length}`, name: parsed.name, columns: ids, isUnique: parsed.unique, type: parsed.unique ? "UNIQUE" : "INDEX" });
      } else {
        rawIndexes.push(sql);
      }
    }
    rawIndexCount += rawIndexes.length;

    const type: PocketBaseCollectionType = collection.type === "auth" || collection.type === "view" ? collection.type : "base";
    const rules: PocketBaseRules = {};
    for (const key of RULE_KEYS) {
      if (key in collection) rules[key] = ruleValue(collection[key]);
    }
    const meta: PocketBaseCollectionMeta = {
      ...(typeof collection.id === "string" ? { id: collection.id } : {}),
      type,
      ...(collection.system === true ? { system: true } : {}),
      rules,
      ...(typeof collection.viewQuery === "string" ? { viewQuery: collection.viewQuery } : {}),
      ...(rawIndexes.length ? { rawIndexes } : {}),
      options: omit(collection, MAPPED_COLLECTION_KEYS),
    };

    return {
      id: nodeId,
      type: "table",
      position: { x: 0, y: 0 },
      data: {
        label: collection.name,
        color: tableColors[i % tableColors.length] ?? colors.DEFAULT_TABLE_COLOR,
        columns,
        order: i,
        ...(indices.length ? { indices } : {}),
        pocketbase: meta,
      },
    };
  });

  let relations = 0;
  const byNodeId = new Map(nodes.map((n) => [n.id, n]));
  collections.forEach((collection, i) => {
    const node = nodes[i];
    if (!node) return;
    node.data.columns = node.data.columns.map((column, j) => {
      const field = collection.fields[j];
      if (field?.type !== "relation" || typeof field.collectionId !== "string") return column;
      const targetId = nodeIdByPbId.get(field.collectionId) ?? nodeIdByName.get(field.collectionId);
      const target = targetId ? byNodeId.get(targetId) : undefined;
      const key = target ? primaryKeyColumn(target) : undefined;
      if (!target || !key) {
        // Keep the target id so the export still points at it.
        return { ...column, pocketbase: { ...column.pocketbase, options: { ...column.pocketbase?.options, collectionId: field.collectionId } } };
      }
      relations++;
      return { ...column, ref: { tableId: target.id, columnId: key.id } };
    });
  });

  const laidOut = nodes.length > 1 ? organizeTablesByRelationships(nodes, deriveReferenceEdges(nodes)) : nodes;
  return {
    data: { nodes: laidOut, edges: [], notes: [], zones: [], viewport: { x: 40, y: 40, zoom: 0.8 }, isLocked: false },
    relations,
    rawIndexes: rawIndexCount,
  };
}

// --- Export -------------------------------------------------------------

const sortKeys = (value: Record<string, unknown>) =>
  Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]));

/** The collection id a node is exported with: its imported id, or one derived from the node id. */
export function pocketBaseCollectionId(node: AppNode): string {
  return node.data.pocketbase?.id ?? `pbc_${stableDigits(node.id)}`;
}

function fieldId(column: Column): string {
  return column.pocketbase?.id ?? `${column.type}${stableDigits(column.id)}`;
}

/**
 * A field's options for export. When the type was changed in the diagram, only
 * options that apply to the new type are kept; the rest get PocketBase's defaults.
 */
function fieldOptions(column: Column): Record<string, unknown> {
  const defaults = POCKETBASE_FIELD_DEFAULTS[column.type];
  const stored = column.pocketbase?.options ?? {};
  const sameType = (column.pocketbase?.type ?? column.type) === column.type;
  if (!defaults) return { ...COMMON_FIELD_OPTIONS, ...stored };
  if (sameType) return { ...COMMON_FIELD_OPTIONS, ...defaults, ...stored };
  const allowed = new Set([...Object.keys(COMMON_FIELD_OPTIONS), ...Object.keys(defaults)]);
  return { ...COMMON_FIELD_OPTIONS, ...defaults, ...Object.fromEntries(Object.entries(stored).filter(([key]) => allowed.has(key))) };
}

const quoteIdent = (name: string) => `\`${name.replace(/`/g, "")}\``;

/** The collections of a PocketBase diagram, in the shape Settings → Import collections reads. */
export function exportPocketBaseCollections(diagram: Diagram): PbCollection[] {
  const tables = diagram.data.nodes.filter((n) => n.type === "table" && !n.data.isDeleted);
  const byId = new Map(tables.map((t) => [t.id, t]));
  return tables.map((table) => {
    const meta = table.data.pocketbase;
    const type: PocketBaseCollectionType = meta?.type ?? "base";
    const columns = table.data.columns ?? [];
    const fields: PbField[] = columns.map((column) => {
      const options = fieldOptions(column);
      const field: Record<string, unknown> = { ...options, id: fieldId(column), name: column.name, type: column.type };
      if (column.type !== "autodate") field.required = column.pk ? true : column.nullable === false;
      if (column.type === "relation") {
        const target = column.ref ? byId.get(column.ref.tableId) : undefined;
        const collectionId = target ? pocketBaseCollectionId(target) : options.collectionId;
        if (typeof collectionId === "string") field.collectionId = collectionId;
      } else {
        delete field.collectionId;
      }
      return sortKeys(field) as PbField;
    });
    const columnName = new Map(columns.map((c) => [c.id, c.name]));
    const indexes = [
      ...(table.data.indices ?? [])
        .filter((index) => index.columns.length > 0 && index.columns.every((id) => columnName.has(id)))
        .map((index) =>
          `CREATE ${index.isUnique ? "UNIQUE " : ""}INDEX ${quoteIdent(index.name || `idx_${table.data.label}`)} ON ${quoteIdent(table.data.label)} (${index.columns.map((id) => quoteIdent(columnName.get(id) ?? id)).join(", ")})`,
        ),
      ...(meta?.rawIndexes ?? []),
    ];
    const rules = meta?.rules ?? {};
    const ruleEntries: Record<string, string | null> = {
      listRule: rules.listRule ?? null,
      viewRule: rules.viewRule ?? null,
      createRule: rules.createRule ?? null,
      updateRule: rules.updateRule ?? null,
      deleteRule: rules.deleteRule ?? null,
    };
    if (type === "auth") {
      ruleEntries.authRule = rules.authRule ?? "";
      ruleEntries.manageRule = rules.manageRule ?? null;
    }
    const collection: Record<string, unknown> = {
      ...(meta?.options ?? {}),
      id: pocketBaseCollectionId(table),
      name: table.data.label,
      type,
      system: meta?.system ?? false,
      ...ruleEntries,
      fields,
      indexes,
    };
    if (type === "view") {
      collection.viewQuery = meta?.viewQuery ?? "";
      // View collections are read-only: no write rules, no indexes.
      collection.createRule = null;
      collection.updateRule = null;
      collection.deleteRule = null;
      collection.indexes = [];
    }
    return collection as PbCollection;
  });
}

/** `pb_schema.json` for Settings → Import collections. */
export function exportPocketBaseSchemaJson(diagram: Diagram): string {
  return JSON.stringify(exportPocketBaseCollections(diagram), null, 2);
}

/**
 * A JS migration for `pb_migrations/`, in the snapshot style PocketBase writes
 * itself: it imports the collections without deleting ones that aren't listed.
 */
export function exportPocketBaseMigration(diagram: Diagram): string {
  const snapshot = JSON.stringify(exportPocketBaseCollections(diagram), null, 2).replace(/\n/g, "\n  ");
  return `/// <reference path="../pb_data/types.d.ts" />
// Generated by ThothBlueprint from "${diagram.name.replace(/[\r\n]/g, " ")}".
// Save as pb_migrations/${migrationTimestamp()}_thoth_${slug(diagram.name)}.js
// importCollections(snapshot, false) creates or updates the collections listed
// here and leaves every other collection (and its records) alone.
migrate((app) => {
  const snapshot = ${snapshot};

  return app.importCollections(snapshot, false);
}, (app) => {
  // A snapshot can't be undone automatically: restore a backup to roll back.
  return null;
});
`;
}

export function migrationTimestamp(date = new Date()): string {
  return String(Math.floor(date.getTime() / 1000));
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "schema";

// --- TypeScript types -----------------------------------------------------

const pascal = (text: string) =>
  text
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("") || "Collection";

const tsKey = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));

const multiple = (column: Column) => {
  const max = column.pocketbase?.options?.maxSelect;
  return typeof max === "number" && max !== 1;
};

function tsType(column: Column, enumName: string | undefined): string {
  switch (column.type) {
    case "number":
      return "number";
    case "bool":
      return "boolean";
    case "date":
    case "autodate":
      return "IsoDateString";
    case "editor":
      return "HTMLString";
    case "select": {
      const base = enumName ?? "string";
      return multiple(column) ? `${base}[]` : base;
    }
    case "file":
      return multiple(column) ? "string[]" : "string";
    case "relation":
      return multiple(column) ? "RecordIdString[]" : "RecordIdString";
    case "json":
      return "unknown";
    case "geoPoint":
      return "{ lon: number; lat: number }";
    default:
      return "string";
  }
}

/** Fields the record types leave out: the id and auth's hidden secrets. */
const SKIPPED_IN_TYPES = new Set(["id", "password", "tokenKey"]);

/** Record and response types for the PocketBase JS SDK, in the style of pocketbase-typegen. */
export function exportPocketBaseTypes(diagram: Diagram): string {
  const tables = diagram.data.nodes.filter((n) => n.type === "table" && !n.data.isDeleted);
  const lines: string[] = [
    `/**`,
    ` * PocketBase types generated by ThothBlueprint from "${diagram.name.replace(/\*\//g, "")}".`,
    ` * Use with the JS SDK: const pb = new PocketBase(url) as TypedPocketBase;`,
    ` */`,
    `import type PocketBase from "pocketbase";`,
    `import type { RecordService } from "pocketbase";`,
    ``,
    `export enum Collections {`,
    ...tables.map((t) => `  ${pascal(t.data.label)} = ${JSON.stringify(t.data.label)},`),
    `}`,
    ``,
    `export type IsoDateString = string;`,
    `export type RecordIdString = string;`,
    `export type HTMLString = string;`,
    ``,
    `type ExpandType<T> = unknown extends T ? (T extends unknown ? { expand?: unknown } : { expand: T }) : { expand: T };`,
    ``,
    `export type BaseSystemFields<T = unknown> = {`,
    `  id: RecordIdString;`,
    `  collectionId: string;`,
    `  collectionName: Collections;`,
    `} & ExpandType<T>;`,
    ``,
    `export type AuthSystemFields<T = unknown> = {`,
    `  email: string;`,
    `  emailVisibility: boolean;`,
    `  verified: boolean;`,
    `} & BaseSystemFields<T>;`,
    ``,
  ];

  for (const table of tables) {
    const name = pascal(table.data.label);
    const isAuth = table.data.pocketbase?.type === "auth";
    const columns = (table.data.columns ?? []).filter(
      (c) => !SKIPPED_IN_TYPES.has(c.name) && !(isAuth && ["email", "emailVisibility", "verified"].includes(c.name)),
    );
    const enumNames = new Map<string, string>();
    for (const column of columns) {
      const values = column.pocketbase?.options?.values;
      if (column.type !== "select" || !Array.isArray(values) || values.length === 0) continue;
      const enumName = `${name}${pascal(column.name)}Options`;
      enumNames.set(column.id, enumName);
      lines.push(`export type ${enumName} = ${values.map((v) => JSON.stringify(String(v))).join(" | ")};`);
    }
    if (enumNames.size) lines.push("");
    lines.push(`export type ${name}Record = {`);
    for (const column of columns) {
      const optional = column.nullable !== false && column.type !== "autodate" ? "?" : "";
      lines.push(`  ${tsKey(column.name)}${optional}: ${tsType(column, enumNames.get(column.id))};`);
    }
    lines.push(`};`, ``);
    lines.push(`export type ${name}Response<Texpand = unknown> = Required<${name}Record> & ${isAuth ? "AuthSystemFields" : "BaseSystemFields"}<Texpand>;`, ``);
  }

  lines.push(`export type CollectionRecords = {`);
  for (const t of tables) lines.push(`  ${tsKey(t.data.label)}: ${pascal(t.data.label)}Record;`);
  lines.push(`};`, ``, `export type CollectionResponses = {`);
  for (const t of tables) lines.push(`  ${tsKey(t.data.label)}: ${pascal(t.data.label)}Response;`);
  lines.push(`};`, ``, `export type TypedPocketBase = PocketBase & {`);
  for (const t of tables) lines.push(`  collection(idOrName: ${JSON.stringify(t.data.label)}): RecordService<${pascal(t.data.label)}Response>;`);
  if (tables.length === 0) lines.push(`  collection(idOrName: string): RecordService;`);
  lines.push(`};`, ``);
  return lines.join("\n");
}

/** Auth system fields missing from a collection, ready to add when it becomes an auth collection. */
export function missingAuthFields(columns: readonly Column[], idPrefix: string): Column[] {
  const names = new Set(columns.map((c) => c.name));
  return POCKETBASE_AUTH_FIELDS.filter((f) => !names.has(f.name)).map((field, i) => ({
    id: `${idPrefix}_${i}`,
    name: field.name,
    type: field.type,
    nullable: !field.required,
    pocketbase: { type: field.type, options: { ...field.options } },
  }));
}
