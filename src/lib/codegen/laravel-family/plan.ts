import { toSnakeCase } from "../core/naming";
import { type CodegenContext } from "../core/target";
import { addSeconds, timestampParts } from "../core/text";
import { type CgForeignKey, type CgTable } from "../core/types";
import { buildBlueprint, foreignCalls, type BlueprintOptions } from "./blueprint";
import { type BpPrinter, type PrintState } from "./printers";

export interface PlannedMigration {
  /** e.g. 2026_12_06_101500_create_users_table */
  name: string;
  /** Builder lines (without indentation). */
  lines: string[];
  state: PrintState;
}

export interface CreateMigration extends PlannedMigration {
  kind: "create";
  table: CgTable;
}

export interface ForeignKeyMigration extends PlannedMigration {
  kind: "foreignKeys";
  /** Lines grouped per table for `Schema::table(...)` blocks. */
  perTable: Array<{ table: string; lines: string[]; fks: CgForeignKey[] }>;
}

/** YYYY_MM_DD_HHMMSS, the Laravel migration prefix. Laravel Go/Rust use UTC. */
export function laravelStamp(date: Date, utc = false): string {
  const t = utc ? timestampParts(new Date(date.getTime() + date.getTimezoneOffset() * 60000)) : timestampParts(date);
  return `${t.year}_${t.month}_${t.day}_${t.hour}${t.minute}${t.second}`;
}

/** Migration names that are valid identifiers in every language (no leading digits needed). */
export function migrationSlug(table: CgTable): string {
  return `create_${toSnakeCase(table.name) || "table"}_table`;
}

/**
 * One migration per table in dependency order, plus a final migration for
 * foreign keys that close a cycle between tables.
 */
export function planMigrations(
  ctx: CodegenContext,
  printer: BpPrinter,
  addConventions: boolean,
  stamp: (date: Date) => string = (d) => laravelStamp(d)
): Array<CreateMigration | ForeignKeyMigration> {
  const opts: BlueprintOptions = {
    foreignKeys: ctx.options.foreignKeys,
    addConventions,
    supports: printer.supports,
  };
  const plans: Array<CreateMigration | ForeignKeyMigration> = [];
  const later: CgForeignKey[] = [];

  ctx.schema.tables.forEach((table, i) => {
    ctx.progress?.("Writing migrations", i + 1, ctx.schema.tables.length);
    const bp = buildBlueprint(table, opts);
    const state: PrintState = { usesRaw: false };
    const lines = bp.statements.flatMap((s) => printer.print(s, state));
    plans.push({
      kind: "create",
      name: `${stamp(addSeconds(ctx.now, i))}_${migrationSlug(table)}`,
      table,
      lines,
      state,
    });
    later.push(...bp.laterForeignKeys);
  });

  if (later.length > 0) {
    const state: PrintState = { usesRaw: false };
    const perTable: ForeignKeyMigration["perTable"] = [];
    for (const fk of later) {
      let group = perTable.find((g) => g.table === fk.table);
      if (!group) {
        group = { table: fk.table, lines: [], fks: [] };
        perTable.push(group);
      }
      group.fks.push(fk);
      group.lines.push(...printer.print({ calls: foreignCalls(fk, opts) }, state));
    }
    plans.push({
      kind: "foreignKeys",
      name: `${stamp(addSeconds(ctx.now, ctx.schema.tables.length))}_add_foreign_keys`,
      lines: perTable.flatMap((g) => g.lines),
      perTable,
      state,
    });
  }
  return plans;
}
