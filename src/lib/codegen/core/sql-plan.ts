import { foreignKeySql, tableSql } from "./sql";
import { type CodegenContext } from "./target";
import { addSeconds } from "./text";
import { type CgTable } from "./types";

export interface SqlMigration {
  /** Creation time of this migration (base time + index seconds). */
  at: Date;
  /** The table it creates, or undefined for the foreign-key migration. */
  table?: CgTable | undefined;
  up: string[];
  down: string[];
}

/**
 * Raw-SQL migrations: one per table in dependency order, then one that adds every
 * foreign key (SQLite declares them inline instead, so it has none).
 */
export function planSqlMigrations(ctx: CodegenContext): SqlMigration[] {
  const { diagram, schema, options } = ctx;
  ctx.progress?.("Exporting SQL");
  const migrations: SqlMigration[] = schema.tables.map((table, i) => {
    const sql = tableSql(diagram, table, options.foreignKeys);
    ctx.progress?.("Writing migrations", i + 1, schema.tables.length);
    return { at: addSeconds(ctx.now, i), table, up: sql.up, down: sql.down };
  });
  if (options.foreignKeys) {
    const { up, down } = foreignKeySql(diagram, schema);
    if (up.length > 0) migrations.push({ at: addSeconds(ctx.now, schema.tables.length), up, down });
  }
  return migrations;
}

/** All statements in one list (single-file migrations such as Doctrine or Drizzle). */
export function flattenSqlMigrations(migrations: SqlMigration[]): { up: string[]; down: string[] } {
  return {
    up: migrations.flatMap((m) => m.up),
    down: [...migrations].reverse().flatMap((m) => m.down),
  };
}
