import { isFixedKeyColumn } from "@/lib/dialects";
import { type AppNode, type Column, type Diagram } from "@/lib/types";
import { fieldPath } from "./fields";
import { collectionPath, defaultDocParam, parentCollection } from "./subcollections";

/**
 * Firestore exporters: `firestore.indexes.json` and a draft `firestore.rules`.
 * Both are starting points to review; the rules in particular deny every
 * request until real auth conditions are written.
 */

const tablesOf = (diagram: Diagram) => (diagram.data.nodes ?? []).filter((n) => n.type === "table" && !n.data.isDeleted);

/** Top-level fields stored in a document: everything but the document ID row. */
const storedTopLevel = (table: AppNode) =>
  (table.data.columns ?? []).filter((c) => !c.parentId && !isFixedKeyColumn("firestore", c));

// ---- firestore.indexes.json ----------------------------------------------------

interface IndexFieldJson {
  fieldPath: string;
  order?: "ASCENDING" | "DESCENDING";
  arrayConfig?: "CONTAINS";
}

/**
 * Composite indexes in the format `firebase deploy --only firestore:indexes`
 * reads. Single-field indexes are left out: Firestore creates them
 * automatically, and listing one under fieldOverrides would replace the
 * automatic ones for that field.
 */
export function exportFirestoreIndexes(diagram: Diagram): string {
  const indexes: { collectionGroup: string; queryScope: string; fields: IndexFieldJson[] }[] = [];
  for (const table of tablesOf(diagram)) {
    const columns = table.data.columns ?? [];
    for (const index of table.data.indices ?? []) {
      const fields: IndexFieldJson[] = [];
      for (const columnId of index.columns) {
        const column = columns.find((c) => c.id === columnId);
        if (!column) continue;
        const path = isFixedKeyColumn("firestore", column) ? "__name__" : fieldPath(columns, column.id);
        const mode = index.fieldModes?.[columnId];
        fields.push(mode === "CONTAINS" ? { fieldPath: path, arrayConfig: "CONTAINS" } : { fieldPath: path, order: mode === "DESCENDING" ? "DESCENDING" : "ASCENDING" });
      }
      if (fields.length < 2) continue;
      indexes.push({
        collectionGroup: table.data.label,
        queryScope: index.queryScope ?? (table.data.isCollectionGroup ? "COLLECTION_GROUP" : "COLLECTION"),
        fields,
      });
    }
  }
  return `${JSON.stringify({ indexes, fieldOverrides: [] }, null, 2)}\n`;
}

/** Composite indexes that need two or more fields, and how many single-field ones were left out. */
export function firestoreIndexCounts(diagram: Diagram): { composite: number; singleField: number } {
  let composite = 0;
  let singleField = 0;
  for (const table of tablesOf(diagram)) {
    for (const index of table.data.indices ?? []) {
      if (index.columns.length >= 2) composite++;
      else singleField++;
    }
  }
  return { composite, singleField };
}

// ---- firestore.rules -----------------------------------------------------------

const RULES_TYPE: Record<string, string> = {
  String: "string",
  Integer: "int",
  Double: "number",
  Boolean: "bool",
  Timestamp: "timestamp",
  GeoPoint: "latlng",
  Reference: "path",
  Bytes: "bytes",
  Map: "map",
  Array: "list",
};

const quote = (name: string) => `'${name.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

/** users -> User, order_items -> OrderItem, "line-items" -> LineItem. */
function typeName(label: string): string {
  const singular = label.replace(/ies$/i, "y").replace(/(?<!s)s$/i, "");
  const name = singular
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
  return /^[0-9]/.test(name) ? `C${name}` : name || "Doc";
}

const safeVar = (name: string) => {
  const cleaned = name.replace(/[^A-Za-z0-9_]/g, "_");
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `p_${cleaned}`;
};

/** A check for one top-level field, or null when its type can't be checked in rules. */
function fieldCheck(column: Column): string | null {
  const access = `data[${quote(column.name)}]`;
  let check: string | null;
  if (column.type === "Null") check = `${access} == null`;
  else if (column.enumValues) {
    const values = column.enumValues.split(",").map((v) => v.trim()).filter(Boolean);
    check = values.length ? `${access} in [${values.map(quote).join(", ")}]` : null;
  } else {
    const rulesType = RULES_TYPE[column.type];
    check = rulesType ? `${access} is ${rulesType}` : null;
  }
  if (!check) return null;
  return column.nullable ? `(!(${quote(column.name)} in data) || ${access} == null || ${check})` : check;
}

function validatorFunction(table: AppNode, name: string): string[] {
  const fields = storedTopLevel(table);
  const lines = [`    // ${collectionLabel(table)}: the fields drawn in the diagram, and nothing else.`];
  lines.push(`    function isValid${name}(data) {`);
  const checks: string[] = [`data.keys().hasOnly([${fields.map((f) => quote(f.name)).join(", ")}])`];
  const required = fields.filter((f) => !f.nullable);
  if (required.length) checks.push(`data.keys().hasAll([${required.map((f) => quote(f.name)).join(", ")}])`);
  for (const field of fields) {
    const check = fieldCheck(field);
    if (check) checks.push(check);
  }
  lines.push(`      return ${checks.join("\n        && ")};`);
  lines.push("    }");
  return lines;
}

let labelCache: Map<string, string> | null = null;
const collectionLabel = (table: AppNode) => labelCache?.get(table.id) ?? table.data.label;

/**
 * A `firestore.rules` starting point: one match block per collection (nested
 * for subcollections), a validator per collection that checks keys and types,
 * and every read and write denied until auth conditions are filled in.
 */
export function exportFirestoreRules(diagram: Diagram, now = new Date()): string {
  const tables = tablesOf(diagram);
  const byId = new Map(tables.map((t) => [t.id, t]));
  labelCache = new Map(tables.map((t) => [t.id, collectionPath(t, byId)]));
  const childrenOf = new Map<string | undefined, AppNode[]>();
  for (const table of tables) {
    const parent = parentCollection(table, byId);
    const key = parent?.id;
    const list = childrenOf.get(key);
    if (list) list.push(table);
    else childrenOf.set(key, [table]);
  }

  const names = new Map<string, string>();
  const used = new Set<string>();
  for (const table of tables) {
    let name = typeName(table.data.label);
    for (let i = 2; used.has(name); i++) name = `${typeName(table.data.label)}${i}`;
    used.add(name);
    names.set(table.id, name);
  }

  /** The document variable of a collection: the path param its subcollections use, if one was named. */
  const docVar = (table: AppNode, taken: ReadonlySet<string>) => {
    const fromChild = (childrenOf.get(table.id) ?? []).find((c) => c.data.parentDocParam)?.data.parentDocParam;
    let name = safeVar(fromChild || defaultDocParam(table.data.label));
    for (let i = 2; taken.has(name); i++) name = `${safeVar(fromChild || defaultDocParam(table.data.label))}${i}`;
    return name;
  };

  const out: string[] = [
    "rules_version = '2';",
    "",
    `// DRAFT generated by ThothBlueprint on ${now.toISOString().slice(0, 10)}. Not a security policy yet.`,
    "// Every rule below denies access (`if false`). Replace `false` with real conditions,",
    "// e.g. `request.auth != null && request.auth.uid == userId`, and test with the emulator.",
    "// The isValid… functions check that a written document has only the fields drawn in the",
    "// diagram, its required fields, and top-level types; nested maps are only checked to be maps.",
    "service cloud.firestore {",
    "  match /databases/{database}/documents {",
  ];

  for (const table of tables) {
    out.push(...validatorFunction(table, names.get(table.id) ?? "Doc"), "");
  }

  const writeMatch = (table: AppNode, indent: string, taken: Set<string>) => {
    const variable = docVar(table, taken);
    const scope = new Set(taken).add(variable);
    const name = names.get(table.id) ?? "Doc";
    out.push(`${indent}match /${table.data.label}/{${variable}} {`);
    out.push(`${indent}  allow read: if false;`);
    out.push(`${indent}  allow create, update: if false && isValid${name}(request.resource.data);`);
    out.push(`${indent}  allow delete: if false;`);
    for (const child of childrenOf.get(table.id) ?? []) {
      out.push("");
      writeMatch(child, `${indent}  `, scope);
    }
    out.push(`${indent}}`);
  };
  const roots = childrenOf.get(undefined) ?? [];
  roots.forEach((root, i) => {
    if (i > 0) out.push("");
    writeMatch(root, "    ", new Set(["database"]));
  });

  const groups = tables.filter((t) => t.data.isCollectionGroup);
  for (const table of groups) {
    out.push("");
    out.push(`    // Collection group query across every ${table.data.label} collection.`);
    out.push(`    match /{path=**}/${table.data.label}/{${safeVar(defaultDocParam(table.data.label))}} {`);
    out.push("      allow read: if false;");
    out.push("    }");
  }

  out.push("  }", "}", "");
  labelCache = null;
  return out.join("\n");
}
