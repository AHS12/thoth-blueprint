// Go helpers shared by GORM, Goravel and Laravel Go.

import { GO_RESERVED, safeIdentifier, splitWords, uniqueName } from "../core/naming";
import { type CgColumn, type CgTable } from "../core/types";

const INITIALISMS = new Set([
  "id", "uuid", "url", "uri", "api", "json", "http", "https", "ip", "sql", "html", "xml", "uid",
  "ulid", "sku", "cpu", "ttl", "utc", "ssh", "tls", "smtp", "dns", "acl", "db",
]);

/** Exported Go identifier with Go initialisms: user_id -> UserID, api_url -> APIURL. */
export function goExportedName(name: string): string {
  const words = splitWords(name);
  if (words.length === 0) return "X";
  const id = words
    .map((w) => (INITIALISMS.has(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join("");
  return safeIdentifier(/^[0-9]/.test(id) ? `X${id}` : id, GO_RESERVED);
}

/** Struct field names per column, unique within the struct. */
export function goFieldNames(table: CgTable, used: Set<string> = new Set()): Map<string, string> {
  const names = new Map<string, string>();
  for (const col of table.columns) names.set(col.name, uniqueName(goExportedName(col.name), used));
  return names;
}

/** Go file name for a model: user_profile.go */
export function goFileName(modelName: string): string {
  return splitWords(modelName).join("_") || "model";
}

/** Sorted, grouped import block. */
export function goImports(imports: Iterable<string>): string {
  const list = [...new Set(imports)].sort();
  if (list.length === 0) return "";
  const std = list.filter((i) => !i.includes("."));
  const ext = list.filter((i) => i.includes("."));
  const block = [...std.map((i) => `\t"${i}"`), ...(std.length > 0 && ext.length > 0 ? [""] : []), ...ext.map((i) => `\t"${i}"`)];
  return `import (\n${block.join("\n")}\n)\n\n`;
}

/** Aligns `Name Type \`tags\`` rows the way gofmt does for consecutive fields. */
export function alignFields(rows: Array<[string, string, string]>): string[] {
  const w0 = Math.max(0, ...rows.map((r) => r[0].length));
  const w1 = Math.max(0, ...rows.map((r) => (r[2] ? r[1].length : 0)));
  return rows.map(([name, type, tag]) =>
    tag ? `\t${name.padEnd(w0)} ${type.padEnd(w1)} ${tag}` : `\t${name.padEnd(w0)} ${type}`.trimEnd()
  );
}

export interface GoType {
  type: string;
  imports: string[];
}

/** Go integer type, unsigned when the column is. */
export function goIntType(col: CgColumn): string {
  const u = col.unsigned ? "u" : "";
  switch (col.type) {
    case "tinyInt":
      return `${u}int8`;
    case "smallInt":
      return `${u}int16`;
    case "int":
      return `${u}int32`;
    default:
      return `${u}int64`;
  }
}
