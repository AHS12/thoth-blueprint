import {
  normalizeIdentifier,
  parsePostgreSqlDdlAsync,
  splitQualifiedIdentifier,
  splitStatements,
  stripComments,
} from "@/lib/importer/postgres-ddl-parser";
import { type Diagram, type RlsPolicy, type SqlExtras } from "@/lib/types";
import { uuid } from "@/lib/utils";

/**
 * Supabase schema import: a `supabase db dump` / `pg_dump --schema-only` file,
 * or the SQL files of `supabase/migrations` or `supabase/schemas` pasted one
 * after another.
 *
 * Tables, keys, indexes, enums and comments go through the PostgreSQL parser.
 * On top of that this reads row level security and policies, keeps statements
 * the diagram doesn't draw (functions, triggers, views, extensions) so an
 * export writes them back, and drops pg_dump's session settings, ownership and
 * Supabase's default grants, which every project already has.
 */

/** Schemas Supabase manages; their tables aren't drawn. */
export const SUPABASE_INTERNAL_SCHEMAS = new Set([
  "auth", "storage", "realtime", "extensions", "graphql", "graphql_public", "pgsodium", "pgsodium_masks",
  "vault", "supabase_functions", "supabase_migrations", "net", "pgbouncer", "cron", "_realtime", "_analytics",
]);

/** Roles every Supabase project has; grants to only these are Supabase's defaults. */
const DEFAULT_ROLES = new Set(["anon", "authenticated", "service_role", "postgres", "supabase_admin", "public"]);

/** Columns of the `auth.users` reference card: the ones apps usually point at or read. */
const AUTH_USERS_DDL = `CREATE TABLE "auth"."users" (
  "id" uuid NOT NULL PRIMARY KEY,
  "email" varchar(255),
  "phone" text,
  "created_at" timestamp with time zone,
  "last_sign_in_at" timestamp with time zone,
  "raw_user_meta_data" jsonb
)`;

export interface SupabaseImportResult {
  data: Diagram["data"];
  stats: { tables: number; policies: number; rlsTables: number; kept: number; skipped: number };
}

type Bucket = "parse" | "extension" | "before" | "after" | "skip" | "rls" | "policy";

const tableOf = (raw: string) => {
  const parts = splitQualifiedIdentifier(raw.trim());
  const name = normalizeIdentifier(parts[parts.length - 1] ?? raw);
  const schema = parts.length > 1 ? normalizeIdentifier(parts[parts.length - 2] ?? "") : "public";
  return { schema, name, key: `${schema}.${name}`.toLowerCase() };
};

function rolesOfGrant(statement: string): string[] {
  const match = /\b(?:TO|FROM)\s+(.+?)(?:\s+WITH\s+GRANT\s+OPTION)?\s*$/i.exec(statement);
  if (!match?.[1]) return [];
  return match[1].split(",").map((r) => normalizeIdentifier(r.trim()).toLowerCase());
}

function classify(statement: string): Bucket {
  const s = statement.trim();
  if (/^(SET|RESET|SELECT\s+pg_catalog\.|BEGIN|COMMIT|START\s+TRANSACTION)\b/i.test(s)) return "skip";
  if (/\bOWNER\s+TO\b/i.test(s)) return "skip";
  if (/^COMMENT\s+ON\s+SCHEMA\b/i.test(s)) return "skip";
  if (/^CREATE\s+SCHEMA\s+(IF\s+NOT\s+EXISTS\s+)?"?public"?\s*$/i.test(s)) return "skip";
  if (/^CREATE\s+EXTENSION\b/i.test(s)) return "extension";
  if (/^ALTER\s+DEFAULT\s+PRIVILEGES\b/i.test(s)) return "skip";
  if (/^(GRANT|REVOKE)\b/i.test(s)) {
    const roles = rolesOfGrant(s);
    return roles.length > 0 && roles.every((r) => DEFAULT_ROLES.has(r)) ? "skip" : "after";
  }
  if (/^ALTER\s+TABLE\s+(ONLY\s+)?\S+\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY\s*$/i.test(s)) return "rls";
  if (/^CREATE\s+POLICY\b/i.test(s)) return "policy";
  if (/^CREATE\s+(UNLOGGED\s+)?TABLE\b/i.test(s)) {
    const name = /^CREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)/i.exec(s)?.[1] ?? "";
    if (SUPABASE_INTERNAL_SCHEMAS.has(tableOf(name).schema)) return "skip";
    // Partitions and typed tables (PARTITION OF, OF type) aren't drawn; keep them as SQL.
    if (/\bPARTITION\s+OF\b/i.test(s)) return "after";
    return "parse";
  }
  if (/^CREATE\s+TYPE\s+\S+\s+AS\s+ENUM\b/i.test(s)) return "parse";
  if (/^(CREATE\s+(UNIQUE\s+)?INDEX|COMMENT\s+ON\s+(TABLE|COLUMN))\b/i.test(s)) return "parse";
  if (/^ALTER\s+TABLE\b/i.test(s)) {
    if (/\bADD\s+(CONSTRAINT\s+\S+\s+)?(PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|CHECK)\b/i.test(s)) return "parse";
    if (/\bALTER\s+COLUMN\s+\S+\s+ADD\s+GENERATED\b/i.test(s)) return "parse";
    return "after";
  }
  if (/^ALTER\s+TYPE\b/i.test(s)) return "skip";
  if (/^CREATE\s+(SCHEMA|DOMAIN|TYPE|SEQUENCE)\b/i.test(s)) return "before";
  return "after";
}

/** Text inside the parentheses that open at `start`, and the index after the closing one. */
function balanced(text: string, start: number): { inner: string; end: number } | null {
  if (text[start] !== "(") return null;
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) return { inner: text.slice(start + 1, i), end: i + 1 };
  }
  return null;
}

/** Strips pg_dump's extra parentheses and quoted function names, so expressions read like hand-written SQL. */
export function tidyExpression(expression: string): string {
  let text = expression.trim();
  while (text.startsWith("(")) {
    const inner = balanced(text, 0);
    if (!inner || inner.end !== text.length) break;
    text = inner.inner.trim();
  }
  return text.replace(/"([a-z_][a-z0-9_$]*)"/g, (quoted, name: string) => (RESERVED.has(name) ? quoted : name));
}

/** Words that stay quoted when used as names. */
const RESERVED = new Set([
  "all", "and", "any", "as", "asc", "both", "case", "cast", "check", "column", "constraint", "create", "current_user",
  "default", "desc", "distinct", "do", "else", "end", "false", "for", "foreign", "from", "grant", "group", "having",
  "in", "into", "is", "join", "key", "limit", "not", "null", "offset", "on", "only", "or", "order", "primary",
  "references", "select", "session_user", "table", "then", "to", "true", "union", "unique", "user", "using", "when",
  "where", "with",
]);

/** Parses `CREATE POLICY name ON table [AS …] [FOR …] [TO …] [USING (…)] [WITH CHECK (…)]`. */
export function parsePolicy(statement: string): { table: ReturnType<typeof tableOf>; policy: RlsPolicy } | null {
  const head = /^CREATE\s+POLICY\s+("(?:[^"]|"")+"|\S+)\s+ON\s+((?:"(?:[^"]|"")+"|[\w$]+)(?:\.(?:"(?:[^"]|"")+"|[\w$]+))?)/i.exec(statement.trim());
  if (!head?.[1] || !head[2]) return null;
  const policy: RlsPolicy = { id: uuid(), name: normalizeIdentifier(head[1]).replace(/""/g, '"'), command: "ALL", roles: [] };
  let rest = statement.trim().slice(head[0].length);
  const as = /^\s*AS\s+(PERMISSIVE|RESTRICTIVE)\b/i.exec(rest);
  if (as) {
    if (as[1]?.toUpperCase() === "RESTRICTIVE") policy.restrictive = true;
    rest = rest.slice(as[0].length);
  }
  const forMatch = /^\s*FOR\s+(ALL|SELECT|INSERT|UPDATE|DELETE)\b/i.exec(rest);
  if (forMatch?.[1]) {
    policy.command = forMatch[1].toUpperCase() as RlsPolicy["command"];
    rest = rest.slice(forMatch[0].length);
  }
  const to = /^\s*TO\s+((?:"(?:[^"]|"")+"|[\w$]+)(?:\s*,\s*(?:"(?:[^"]|"")+"|[\w$]+))*)/i.exec(rest);
  if (to?.[1]) {
    policy.roles = to[1].split(",").map((r) => normalizeIdentifier(r.trim())).filter((r) => r.toLowerCase() !== "public");
    rest = rest.slice(to[0].length);
  }
  const using = /^\s*USING\s*/i.exec(rest);
  if (using) {
    const body = balanced(rest, using[0].length);
    if (body) {
      policy.using = tidyExpression(body.inner);
      rest = rest.slice(body.end);
    }
  }
  const check = /^\s*WITH\s+CHECK\s*/i.exec(rest);
  if (check) {
    const body = balanced(rest, check[0].length);
    if (body) policy.withCheck = tidyExpression(body.inner);
  }
  return { table: tableOf(head[2]), policy };
}

export async function parseSupabaseSql(
  sql: string,
  onProgress?: (progress: number, label?: string) => void,
  reorganize = true,
  /** Cancels the import; it then throws ImportCancelledError. */
  signal?: AbortSignal,
): Promise<SupabaseImportResult> {
  const statements = splitStatements(stripComments(sql));
  const toParse: string[] = [];
  const extras: Required<SqlExtras> = { extensions: [], before: [], after: [] };
  const rls = new Set<string>();
  const policies = new Map<string, RlsPolicy[]>();
  let skipped = 0;

  for (const statement of statements) {
    switch (classify(statement)) {
      case "parse":
        toParse.push(statement);
        break;
      case "extension":
        extras.extensions.push(statement.trim());
        break;
      case "before":
        extras.before.push(statement.trim());
        break;
      case "after":
        extras.after.push(statement.trim());
        break;
      case "rls": {
        const name = /^ALTER\s+TABLE\s+(?:ONLY\s+)?(\S+)/i.exec(statement.trim())?.[1];
        if (name) rls.add(tableOf(name).key);
        break;
      }
      case "policy": {
        const parsed = parsePolicy(statement);
        if (parsed) {
          const list = policies.get(parsed.table.key) ?? [];
          list.push(parsed.policy);
          policies.set(parsed.table.key, list);
        } else {
          extras.after.push(statement.trim());
        }
        break;
      }
      default:
        skipped++;
    }
  }

  // Foreign keys to auth.users need the table to exist; it's drawn as a read-only reference card.
  const referencesAuthUsers = toParse.some((s) => /REFERENCES\s+"?auth"?\s*\.\s*"?users"?/i.test(s));
  if (referencesAuthUsers) toParse.unshift(AUTH_USERS_DDL);

  const data = await parsePostgreSqlDdlAsync(toParse.map((s) => `${s};`).join("\n"), onProgress, reorganize, signal);

  let rlsTables = 0;
  let policyCount = 0;
  for (const node of data.nodes) {
    const schema = node.data.schema ?? "public";
    const key = `${schema}.${node.data.label}`.toLowerCase();
    if (schema === "auth" && node.data.label === "users") {
      node.data.isExternal = true;
      node.data.comment = "Supabase Auth users. Shown for relationships; not exported.";
      node.data.color = "#3ECF8E";
      continue;
    }
    if (rls.has(key)) {
      node.data.rlsEnabled = true;
      rlsTables++;
    }
    const list = policies.get(key);
    if (list?.length) {
      node.data.policies = list;
      policyCount += list.length;
    }
  }

  const kept = extras.extensions.length + extras.before.length + extras.after.length;
  return {
    data: {
      ...data,
      platform: "supabase",
      ...(kept ? { sqlExtras: Object.fromEntries(Object.entries(extras).filter(([, list]) => list.length)) as SqlExtras } : {}),
    },
    stats: {
      tables: data.nodes.filter((n) => !n.data.isExternal).length,
      policies: policyCount,
      rlsTables,
      kept,
      skipped,
    },
  };
}
