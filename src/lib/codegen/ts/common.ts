// TypeScript helpers shared by TypeORM, MikroORM, Drizzle and Adonis Lucid.

import { safeIdentifier, toCamelCase, TS_RESERVED, uniqueName } from "../core/naming";
import { type CgColumn, type CgTable } from "../core/types";

/** camelCase property names per column, unique within the class. */
export function tsPropNames(table: CgTable, used: Set<string> = new Set()): Map<string, string> {
  const names = new Map<string, string>();
  for (const col of table.columns) {
    names.set(col.name, uniqueName(safeIdentifier(toCamelCase(col.name) || "column", TS_RESERVED), used));
  }
  return names;
}

/** TypeScript type of a column value as most Node drivers return it. */
export function tsType(col: CgColumn, opts: { bigintAsString?: boolean; dates?: "Date" | "DateTime" } = {}): string {
  const dates = opts.dates ?? "Date";
  switch (col.type) {
    case "bigInt":
      return opts.bigintAsString ? "string" : "number";
    case "decimal":
      return "string";
    case "tinyInt":
    case "smallInt":
    case "int":
    case "float":
    case "double":
    case "year":
      return "number";
    case "boolean":
      return "boolean";
    case "date":
    case "dateTime":
    case "dateTimeTz":
    case "timestamp":
      return dates;
    case "json":
      return "Record<string, unknown>";
    case "binary":
      return "Buffer";
    case "enum":
      return col.enumValues.map((v) => JSON.stringify(v)).join(" | ") || "string";
    default:
      return "string";
  }
}

/** A JS literal for a column default, or null when it is a SQL expression or NULL. */
export function tsDefaultLiteral(col: CgColumn): string | null {
  const d = col.default;
  if (!d) return null;
  switch (d.kind) {
    case "string":
      return JSON.stringify(d.value);
    case "number":
      return String(d.value);
    case "boolean":
      return d.value ? "true" : "false";
    default:
      return null;
  }
}

/** `import { a, b } from "x";` lines, sorted. */
export function tsImportLines(imports: Map<string, Set<string>>, typeOnly: Map<string, Set<string>> = new Map()): string {
  const lines: string[] = [];
  const modules = [...new Set([...imports.keys(), ...typeOnly.keys()])].sort((a, b) => {
    const rel = (m: string) => (m.startsWith(".") || m.startsWith("#") ? 1 : 0);
    return rel(a) - rel(b) || a.localeCompare(b);
  });
  for (const mod of modules) {
    const names = [...(imports.get(mod) ?? [])].sort();
    if (names.length > 0) lines.push(`import { ${names.join(", ")} } from ${JSON.stringify(mod)};`);
    const types = [...(typeOnly.get(mod) ?? [])].sort();
    if (types.length > 0) lines.push(`import type { ${types.join(", ")} } from ${JSON.stringify(mod)};`);
  }
  return lines.join("\n");
}

export function addImport(map: Map<string, Set<string>>, mod: string, name: string): void {
  const set = map.get(mod) ?? new Set<string>();
  set.add(name);
  map.set(mod, set);
}

/** An object literal from entries, skipping undefined values: { a: 1, b: "x" } */
export function objectLiteral(entries: Array<[string, string | undefined | false]>): string {
  const parts = entries.filter((e): e is [string, string] => typeof e[1] === "string").map(([k, v]) => `${k}: ${v}`);
  return parts.length > 0 ? `{ ${parts.join(", ")} }` : "";
}
