import { pluralize, singularize, toSnakeCase, uniqueName } from "./naming";
import { getColumn } from "./schema";
import { type CgForeignKey, type CgSchema, type CgTable } from "./types";

export type RelationKind = "belongsTo" | "hasMany" | "hasOne";

export interface Relation {
  kind: RelationKind;
  /** Property name in snake_case; each generator converts it to its own casing. */
  name: string;
  fk: CgForeignKey;
  /** The table on the other side of the relation. */
  other: CgTable;
  /** belongsTo: at least one foreign-key column is nullable. */
  nullable: boolean;
}

/**
 * Relations for a model: belongsTo for each foreign key on the table, and
 * hasMany/hasOne for each foreign key that references it. Names avoid columns
 * and each other.
 */
const cache = new WeakMap<CgSchema, { byId: Map<string, CgTable>; relations: Map<string, Relation[]> }>();

export function tableRelations(schema: CgSchema, table: CgTable): Relation[] {
  // Generators ask for the same table's relations many times (inverse lookups): compute once per schema
  let entry = cache.get(schema);
  if (!entry) {
    entry = { byId: new Map(schema.tables.map((t) => [t.id, t])), relations: new Map() };
    cache.set(schema, entry);
  }
  const cached = entry.relations.get(table.id);
  if (cached) return cached;
  const relations = computeRelations(entry.byId, table);
  entry.relations.set(table.id, relations);
  return relations;
}

function computeRelations(byId: Map<string, CgTable>, table: CgTable): Relation[] {
  const used = new Set<string>(table.columns.map((c) => toSnakeCase(c.name)));
  const relations: Relation[] = [];

  for (const fk of table.foreignKeys) {
    const other = byId.get(fk.refTableId);
    if (!other) continue;
    const only = fk.columns.length === 1 ? fk.columns[0] : undefined;
    const base =
      only && /_id$/i.test(only)
        ? toSnakeCase(only.replace(/_id$/i, ""))
        : toSnakeCase(singularize(other.name));
    relations.push({
      kind: "belongsTo",
      name: uniqueName(base || "parent", used),
      fk,
      other,
      nullable: fk.columns.some((c) => getColumn(table, c)?.nullable),
    });
  }

  for (const fk of table.referencedBy) {
    const other = byId.get(fk.tableId);
    if (!other) continue;
    const childBase = toSnakeCase(other.name) || "child";
    let base = fk.oneToOne ? singularize(childBase) : pluralize(singularize(childBase));
    const siblings = table.referencedBy.filter((f) => f.tableId === fk.tableId);
    if (siblings.length > 1 || other.id === table.id) {
      const qualifier =
        fk.columns.length === 1 ? toSnakeCase((fk.columns[0] ?? "").replace(/_id$/i, "")) : fk.columns.map(toSnakeCase).join("_");
      base = other.id === table.id && siblings.length === 1 ? (fk.oneToOne ? "child" : "children") : `${base}_by_${qualifier}`;
    }
    relations.push({
      kind: fk.oneToOne ? "hasOne" : "hasMany",
      name: uniqueName(base, used),
      fk,
      other,
      nullable: true,
    });
  }
  return relations;
}
