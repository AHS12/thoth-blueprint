// Quoted strings and names. MySQL strings also allow backslash escapes, PostgreSQL only in E'' strings.
export const MYSQL_QUOTED = /'(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.|"")*"|`[^`]*`/g;
export const POSTGRES_QUOTED = /\bE'(?:[^'\\]|\\.|'')*'|'(?:[^']|'')*'|"(?:[^"]|"")*"|(\$(?:[A-Za-z_]\w*)?\$)[\s\S]*?\1/gi;

const blank = (match: string): string => " ".repeat(match.length);

/**
 * Blanks quoted text and everything in parentheses (CHECK bodies, type arguments),
 * keeping positions, so that keyword searches only see the column's own clauses.
 */
export function maskSql(sql: string, quoted: RegExp): string {
  let masked = sql.replace(quoted, blank);
  let previous: string;
  do {
    previous = masked;
    masked = masked.replace(/\([^()]*\)/g, blank);
  } while (masked !== previous);
  return masked;
}
