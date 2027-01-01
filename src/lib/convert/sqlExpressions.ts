import { type Column } from "@/lib/types";
import { type NeutralType } from "./sqlTypes";
import { type SqlDialect } from "./types";

/** Functions that mean the same everywhere, apart from their name. */
const SHARED_FUNCTIONS = new Set(["ABS", "COALESCE", "LOWER", "UPPER", "ROUND", "NULLIF", "TRIM"]);
const LENGTH_FUNCTIONS = new Set(["LENGTH", "CHAR_LENGTH", "CHARACTER_LENGTH", "LEN"]);
const LENGTH_FUNCTION: Record<SqlDialect, string> = { mysql: "CHAR_LENGTH", postgres: "char_length", sqlite: "LENGTH", mssql: "LEN" };
const KEYWORDS = new Set(["AND", "OR", "NOT", "IN", "IS", "NULL", "BETWEEN", "LIKE", "CASE", "WHEN", "THEN", "ELSE", "END"]);

export function quoteIdentifier(name: string, dialect: SqlDialect): string {
  if (dialect === "mysql") return `\`${name.replace(/`/g, "``")}\``;
  if (dialect === "mssql") return `[${name.replace(/]/g, "]]")}]`;
  return `"${name.replace(/"/g, '""')}"`;
}

const quoteString = (value: string): string => `'${value.replace(/'/g, "''")}'`;

/**
 * Rewrites a check or generated-column expression for another dialect: identifier quotes, casts and
 * the few functions every dialect has. Returns null for anything it can't be sure about, so an
 * expression is either right or reported, never guessed.
 */
export function translateExpression(
  expression: string,
  source: SqlDialect,
  target: SqlDialect,
  columns: ReadonlyArray<{ column: Column; type: NeutralType }>,
): string | null {
  let sql = expression.trim();
  if (source === "postgres") {
    // pg_dump writes IN ('a', 'b') as = ANY (ARRAY['a'::text, 'b'::text])
    sql = sql
      .replace(/::\s*(?:"?[a-z_]\w*"?\.)?(?:character varying|double precision|timestamp with(?:out)? time zone|"?[a-z_]\w*"?)(?:\(\d+(?:,\s*\d+)?\))?(?:\[\])?/gi, "")
      .replace(/=\s*ANY\s*\(+\s*ARRAY\s*\[([^\]]*)\]\s*\)+/gi, (match, list: string) => {
        const opened = (match.match(/\(/g)?.length ?? 0) - (list.match(/\(/g)?.length ?? 0);
        const closed = (match.match(/\)/g)?.length ?? 0) - (list.match(/\)/g)?.length ?? 0);
        // The pattern may have swallowed brackets that belong to the expression around it.
        return `IN (${list})${")".repeat(Math.max(0, closed - opened))}`;
      });
  }

  const byName = new Map(columns.map((c) => [c.column.name.toLowerCase(), c]));
  const token = /\s+|N?'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[(?:[^\]]|]])*]|\d+(?:\.\d+)?|[A-Za-z_]\w*|<>|!=|<=|>=|\|\||[-+*/%(),=<>]/gy;
  const out: string[] = [];
  let position = 0;
  let usesText = false;
  let usesPlus = false;

  const columnReference = (name: string): string | null => {
    const found = byName.get(name.toLowerCase());
    if (!found) return null;
    // A boolean is compared as TRUE/FALSE in PostgreSQL and as 1/0 elsewhere.
    if (found.type.kind === "boolean") return null;
    if (["char", "varchar", "text", "enum"].includes(found.type.kind)) usesText = true;
    return quoteIdentifier(found.column.name, target);
  };

  while (position < sql.length) {
    token.lastIndex = position;
    const match = token.exec(sql);
    if (!match) return null;
    const text = match[0];
    position = token.lastIndex;
    if (/^\s+$/.test(text)) {
      out.push(" ");
    } else if (/^N?'/.test(text) || (text.startsWith('"') && source === "mysql")) {
      const value = text.startsWith('"') ? text.slice(1, -1).replace(/""/g, '"') : text.replace(/^N?'/, "").slice(0, -1).replace(/''/g, "'");
      // MySQL reads backslashes as escapes, the others as text.
      if (value.includes("\\")) return null;
      usesText = true;
      out.push(quoteString(value));
    } else if (/^["`[]/.test(text)) {
      const name = text.slice(1, -1).replace(/""/g, '"').replace(/``/g, "`").replace(/]]/g, "]");
      const reference = columnReference(name);
      if (!reference) return null;
      out.push(reference);
    } else if (/^[A-Za-z_]/.test(text)) {
      const word = text.toUpperCase();
      const isCall = /^\s*\(/.test(sql.slice(position));
      if (KEYWORDS.has(word)) out.push(word);
      else if (isCall && SHARED_FUNCTIONS.has(word)) out.push(word);
      // SQLite's and PostgreSQL's LENGTH count characters; MySQL's counts bytes.
      else if (isCall && LENGTH_FUNCTIONS.has(word) && !(word === "LENGTH" && source === "mysql")) out.push(LENGTH_FUNCTION[target]);
      else {
        const reference = isCall ? null : columnReference(text);
        if (!reference) return null;
        out.push(reference);
      }
    } else if (text === "||") {
      // Concatenation in PostgreSQL and SQLite, OR in MySQL
      if (!["postgres", "sqlite"].includes(source) || !["postgres", "sqlite"].includes(target)) return null;
      out.push(text);
    } else if (text === "/") {
      // Whole-number division in most dialects, exact in MySQL
      if (source === "mysql" || target === "mysql") return null;
      out.push(text);
    } else {
      if (text === "+") usesPlus = true;
      out.push(text === "!=" ? "<>" : text);
    }
  }
  // "+" joins text in SQL Server only
  if (usesPlus && usesText) return null;
  return out.join("").trim();
}

const NOW = /^(?:(?:CURRENT_TIMESTAMP|LOCALTIMESTAMP|LOCALTIME)(?:\(\d*\))?|(?:NOW|TRANSACTION_TIMESTAMP|STATEMENT_TIMESTAMP|GETDATE|GETUTCDATE|SYSDATETIME|SYSUTCDATETIME|SYSDATETIMEOFFSET)\(\d*\)|DATETIME\('NOW'\))$/i;
const TODAY = /^(?:CURRENT_DATE(?:\(\))?|CURDATE\(\)|DATE\('NOW'\))$/i;
const TIME_OF_DAY = /^(?:CURRENT_TIME(?:\(\d*\))?|CURTIME\(\d*\)|TIME\('NOW'\))$/i;
const NEW_UUID = /^(GEN_RANDOM_UUID|UUID_GENERATE_V4|UUID|NEWID|NEWSEQUENTIALID)\(\)$/i;

const UUID_DEFAULT: Record<SqlDialect, string | null> = {
  mysql: "UUID()",
  postgres: "gen_random_uuid()",
  mssql: "NEWID()",
  // SQLite has no UUID function
  sqlite: null,
};

export type ConvertedDefault =
  | { status: "kept"; value: Column["defaultValue"] }
  /** The default fills the column from a sequence: it becomes auto-increment. */
  | { status: "sequence" }
  | { status: "removed" };

const kept = (value: Column["defaultValue"]): ConvertedDefault => ({ status: "kept", value });
const REMOVED: ConvertedDefault = { status: "removed" };

const stripParens = (value: string): string => {
  let text = value.trim();
  while (/^\([^()]*(\([^()]*\)[^()]*)*\)$/.test(text)) text = text.slice(1, -1).trim();
  return text;
};

export function convertDefault(value: Column["defaultValue"], type: NeutralType, target: SqlDialect): ConvertedDefault {
  if (value === undefined || value === null || value === "") return kept(value);

  let text = typeof value === "string" ? value.trim() : String(value);
  let quoted = false;
  if (typeof value === "string") {
    if (!/^'/.test(text) && /^\(/.test(text)) text = stripParens(text);
    if (/^nextval\s*\(/i.test(text)) return { status: "sequence" };
    // 'active'::character varying
    const literal = /^(?:[NEB])?'((?:[^']|'')*)'(?:::.+)?$/is.exec(text);
    if (literal) {
      quoted = true;
      text = (literal[1] ?? "").replace(/''/g, "'");
    } else {
      text = text.replace(/::[\w\s".]+(\(\d+(,\s*\d+)?\))?(\[\])?$/, "").trim();
    }
  }
  if (/^NULL$/i.test(text) && !quoted) return kept(null);

  if (type.kind === "boolean") {
    const on = /^(1|true|t|yes|on)$/i.test(text);
    if (!on && !/^(0|false|f|no|off)$/i.test(text)) return REMOVED;
    return kept(target === "postgres" ? String(on) : on ? 1 : 0);
  }

  const compact = text.replace(/\s+/g, "");
  if (!quoted) {
    // "now() at time zone 'utc'" and "timezone('utc', now())" are still the current moment
    const moment = compact.replace(/ATTIMEZONE'UTC'$/i, "").replace(/^TIMEZONE\('UTC'(?:::TEXT)?,(.+)\)$/i, "$1");
    const isNow = NOW.test(moment);
    if (isNow || TODAY.test(compact) || TIME_OF_DAY.test(compact)) {
      if (type.kind === "date") return kept(target === "mssql" ? "CAST(GETDATE() AS DATE)" : "CURRENT_DATE");
      if (type.kind === "time") return kept(target === "mssql" ? "CAST(GETDATE() AS TIME)" : target === "postgres" ? "LOCALTIME" : "CURRENT_TIME");
      if (type.kind === "datetime" && isNow) return kept("CURRENT_TIMESTAMP");
      return REMOVED;
    }
    if (NEW_UUID.test(compact)) {
      const uuid = UUID_DEFAULT[target];
      return uuid ? kept(uuid) : REMOVED;
    }
  }

  if (type.kind === "array") {
    if (!/^(\{\}|ARRAY\[\])$/i.test(compact)) return REMOVED;
    return kept("[]");
  }
  if (["computed", "rowversion", "spatial"].includes(type.kind)) return REMOVED;
  if (["blob", "binary", "varbinary", "bits"].includes(type.kind)) return REMOVED;

  if (typeof value === "string" && !quoted && /^[A-Za-z_][\w.]*\s*\(.*\)$|::|^\(/s.test(text)) return REMOVED;
  if (["integer", "decimal", "money", "float", "year"].includes(type.kind)) {
    return /^[-+]?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(text) ? kept(Number.isSafeInteger(Number(text)) ? Number(text) : text) : REMOVED;
  }
  // MySQL's "zero date" is not a date anywhere else
  if (["date", "datetime"].includes(type.kind) && !/^\d{4}-(?!00)\d{2}-(?!00)\d{2}/.test(text)) return REMOVED;
  if (type.kind === "uuid" && !/^[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}$/i.test(text)) return REMOVED;
  return kept(text);
}
