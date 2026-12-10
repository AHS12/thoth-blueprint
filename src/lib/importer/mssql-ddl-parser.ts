import { createYielder } from "./yield";
import { tableColors } from "@/lib/colors";
import { DbRelationship } from "@/lib/constants";
import { organizeTablesByRelationships } from "@/lib/layout-algorithms";
import {
  type AppEdge,
  type AppNode,
  type AppNoteNode,
  type CheckConstraint,
  type Column,
  type Diagram,
  type EdgeData,
  type Index,
  type IndexType,
} from "@/lib/types";
import { uuid } from "../utils";

interface ParsedTableRef {
  schema?: string;
  name: string;
  qualifiedName: string;
}

interface ParsedForeignKey {
  sourceTable: ParsedTableRef;
  sourceColumns: string[];
  targetTable: ParsedTableRef;
  targetColumns: string[];
  constraintName: string;
  onDelete?: string;
  onUpdate?: string;
}

interface Diagnostic {
  level: "info" | "warning" | "error";
  message: string;
  table?: string;
  detail?: string;
}

interface TableRecord {
  ref: ParsedTableRef;
  columns: Column[];
  indices: Index[];
  checkConstraints: CheckConstraint[];
  comment: string;
}

interface ParserContext {
  diagnostics: Diagnostic[];
  foreignKeys: ParsedForeignKey[];
  /** Views that were skipped, so an index on an indexed view is not reported as an error. */
  skippedViews: Set<string>;
}

const DEFAULT_SCHEMA = "dbo";

const MAX_CAPABLE_TYPES = ["VARCHAR", "NVARCHAR", "VARBINARY"];
const LENGTH_TYPES = ["CHAR", "VARCHAR", "NCHAR", "NVARCHAR", "BINARY", "VARBINARY"];
const FRACTIONAL_TYPES = ["DATETIME2", "DATETIMEOFFSET", "TIME", "FLOAT"];

const TYPE_SYNONYMS: Record<string, string> = {
  INTEGER: "INT",
  DEC: "DECIMAL",
  TIMESTAMP: "ROWVERSION",
  CHARACTER: "CHAR",
};

const MULTI_WORD_TYPES: Array<[RegExp, string]> = [
  [/^double\s+precision\b/i, "FLOAT"],
  [/^national\s+char(?:acter)?\s+varying\b/i, "NVARCHAR"],
  [/^national\s+char(?:acter)?\b/i, "NCHAR"],
  [/^char(?:acter)?\s+varying\b/i, "VARCHAR"],
  [/^binary\s+varying\b/i, "VARBINARY"],
];

// Words that begin a new T-SQL statement. T-SQL does not require semicolons,
// so statements inside a batch are split on these.
const STATEMENT_STARTS = new Set([
  "CREATE", "ALTER", "DROP", "EXEC", "EXECUTE", "IF", "ELSE", "BEGIN", "END",
  "PRINT", "INSERT", "UPDATE", "DELETE", "SELECT", "MERGE", "TRUNCATE", "DECLARE",
  "SET", "USE", "GRANT", "DENY", "REVOKE", "RAISERROR", "THROW", "RETURN",
  "COMMIT", "ROLLBACK", "WHILE", "WAITFOR",
]);

const DROPPABLE_OBJECTS = new Set([
  "TABLE", "VIEW", "INDEX", "PROC", "PROCEDURE", "FUNCTION", "TRIGGER", "SCHEMA",
  "DATABASE", "TYPE", "SEQUENCE", "SYNONYM", "USER", "ROLE", "LOGIN", "STATISTICS",
]);

const IF_EXISTS_PRECEDERS = new Set([
  "TABLE", "VIEW", "INDEX", "PROC", "PROCEDURE", "FUNCTION", "TRIGGER", "SCHEMA",
  "DATABASE", "TYPE", "SEQUENCE", "SYNONYM", "CONSTRAINT", "COLUMN",
]);

const SKIPPED_OBJECT_LABELS: Record<string, string> = {
  VIEW: "view",
  PROC: "procedure",
  PROCEDURE: "procedure",
  FUNCTION: "function",
  TRIGGER: "trigger",
  SEQUENCE: "sequence",
  TYPE: "user-defined type",
  SYNONYM: "synonym",
};

// --- Lexical helpers --------------------------------------------------------

const isWordChar = (ch: string): boolean => /[A-Za-z0-9_@#$]/.test(ch);
const isWordStart = (ch: string): boolean => /[A-Za-z_]/.test(ch);

/**
 * If `text[i]` opens a string literal, a [bracketed] identifier or a "quoted"
 * identifier, returns the index just past its end. Otherwise returns -1.
 */
function skipQuoted(text: string, i: number): number {
  const open = text.charAt(i);
  const close = open === "[" ? "]" : open;
  if (open !== "'" && open !== "[" && open !== '"') return -1;

  let j = i + 1;
  while (j < text.length) {
    if (text.charAt(j) === close) {
      // A doubled closing character is an escape: 'it''s', [a]]b], "a""b"
      if (text.charAt(j + 1) === close) {
        j += 2;
        continue;
      }
      return j + 1;
    }
    j++;
  }
  return text.length;
}

function skipWhitespace(text: string, i: number): number {
  let j = i;
  while (j < text.length && /\s/.test(text.charAt(j))) j++;
  return j;
}

function stripComments(sql: string): string {
  const out: string[] = [];
  const n = sql.length;
  let i = 0;
  let start = 0;

  while (i < n) {
    const ch = sql.charAt(i);
    const quotedEnd = skipQuoted(sql, i);
    if (quotedEnd !== -1) {
      i = quotedEnd;
      continue;
    }

    if (ch === "-" && sql.charAt(i + 1) === "-") {
      out.push(sql.slice(start, i));
      while (i < n && sql.charAt(i) !== "\n") i++;
      start = i;
      continue;
    }

    if (ch === "/" && sql.charAt(i + 1) === "*") {
      out.push(sql.slice(start, i), " ");
      // T-SQL block comments nest
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (sql.charAt(i) === "/" && sql.charAt(i + 1) === "*") {
          depth++;
          i += 2;
        } else if (sql.charAt(i) === "*" && sql.charAt(i + 1) === "/") {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
      start = i;
      continue;
    }

    i++;
  }

  out.push(sql.slice(start));
  return out.join("");
}

/** Splits a script on `GO` batch separators (a line holding only GO). */
function splitBatches(sql: string): string[] {
  const batches: string[] = [];
  const n = sql.length;
  let i = 0;
  let start = 0;

  while (i < n) {
    const atLineStart = i === 0 || sql.charAt(i - 1) === "\n";
    if (atLineStart) {
      let lineEnd = sql.indexOf("\n", i);
      if (lineEnd === -1) lineEnd = n;
      if (/^\s*GO(?:\s+\d+)?\s*;?\s*$/i.test(sql.slice(i, lineEnd))) {
        batches.push(sql.slice(start, i));
        i = Math.min(lineEnd + 1, n);
        start = i;
        continue;
      }
    }

    const quotedEnd = skipQuoted(sql, i);
    i = quotedEnd !== -1 ? quotedEnd : i + 1;
  }

  batches.push(sql.slice(start));
  return batches.filter((b) => b.trim().length > 0);
}

function peekWord(text: string, from: number): string {
  const i = skipWhitespace(text, from);
  const ch = text.charAt(i);
  if (ch === "(") return "(";
  if (!isWordStart(ch)) return "";
  let j = i + 1;
  while (j < text.length && isWordChar(text.charAt(j))) j++;
  return text.slice(i, j).toUpperCase();
}

function isFirstOnLine(text: string, i: number): boolean {
  let j = i - 1;
  while (j >= 0 && text.charAt(j) !== "\n") {
    if (!/\s/.test(text.charAt(j))) return false;
    j--;
  }
  return true;
}

function startsNewStatement(
  word: string,
  prevWord: string,
  headWord: string,
  text: string,
  wordStart: number,
  wordEnd: number
): boolean {
  if (!STATEMENT_STARTS.has(word)) return false;

  // GRANT SELECT, INSERT, UPDATE ON ... / GRANT CREATE TABLE TO ...
  if (headWord === "GRANT" || headWord === "DENY" || headWord === "REVOKE") {
    return isFirstOnLine(text, wordStart);
  }

  const next = peekWord(text, wordEnd);
  switch (word) {
    case "UPDATE":
    case "DELETE":
      // ON DELETE CASCADE / ON UPDATE NO ACTION
      return prevWord !== "ON";
    case "SET":
      // ON DELETE SET NULL, ALTER TABLE t SET (SYSTEM_VERSIONING = ON)
      return prevWord !== "DELETE" && prevWord !== "UPDATE" && next !== "(";
    case "IF":
      // DROP TABLE IF EXISTS
      return !IF_EXISTS_PRECEDERS.has(prevWord);
    case "DROP":
      // ALTER TABLE t DROP CONSTRAINT / DROP COLUMN
      return DROPPABLE_OBJECTS.has(next);
    case "ALTER":
      // ALTER TABLE t ALTER COLUMN
      return next !== "COLUMN";
    default:
      return true;
  }
}

/** Splits one batch into statements on `;` and on statement-starting keywords. */
function splitStatements(batch: string): string[] {
  const statements: string[] = [];
  const n = batch.length;
  let i = 0;
  let start = 0;
  let depth = 0;
  let prevWord = "";
  let headWord = "";

  const push = (end: number) => {
    const s = batch.slice(start, end).trim();
    if (s) statements.push(s);
    prevWord = "";
    headWord = "";
  };

  while (i < n) {
    const ch = batch.charAt(i);
    const quotedEnd = skipQuoted(batch, i);
    if (quotedEnd !== -1) {
      // N'...' — the N prefix was read as a word; a quoted identifier is not a keyword
      if (ch !== "'") prevWord = "";
      i = quotedEnd;
      continue;
    }

    if (ch === "(") {
      depth++;
      i++;
      continue;
    }
    if (ch === ")") {
      if (depth > 0) depth--;
      i++;
      continue;
    }
    if (ch === ";" && depth === 0) {
      push(i);
      start = i + 1;
      i++;
      continue;
    }

    if (depth === 0 && isWordStart(ch) && (i === 0 || !isWordChar(batch.charAt(i - 1)))) {
      let j = i + 1;
      while (j < n && isWordChar(batch.charAt(j))) j++;
      const word = batch.slice(i, j).toUpperCase();
      if (headWord && startsNewStatement(word, prevWord, headWord, batch, i, j)) {
        push(i);
        start = i;
      }
      if (!headWord) headWord = word;
      prevWord = word;
      i = j;
      continue;
    }

    i++;
  }

  push(n);
  return statements;
}

/** Index of the parenthesis closing the one at `openIndex`, or -1. */
function findMatchingParen(text: string, openIndex: number): number {
  let depth = 0;
  let i = openIndex;
  while (i < text.length) {
    const quotedEnd = skipQuoted(text, i);
    if (quotedEnd !== -1) {
      i = quotedEnd;
      continue;
    }
    const ch = text.charAt(i);
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function splitTopLevelItems(body: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;

  while (i < body.length) {
    const quotedEnd = skipQuoted(body, i);
    if (quotedEnd !== -1) {
      i = quotedEnd;
      continue;
    }
    const ch = body.charAt(i);
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if (ch === "," && depth === 0) {
      const item = body.slice(start, i).trim();
      if (item) items.push(item);
      start = i + 1;
    }
    i++;
  }

  const last = body.slice(start).trim();
  if (last) items.push(last);
  return items;
}

/**
 * Replaces string literals and everything inside parentheses with spaces,
 * keeping the length, so keyword searches only see the top level and the
 * resulting positions can be used on the original text.
 */
function maskNested(text: string): string {
  const chars = text.split("");
  let depth = 0;
  let i = 0;

  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === "'") {
      const end = skipQuoted(text, i);
      for (let k = i; k < end; k++) chars[k] = " ";
      i = end;
      continue;
    }
    if (ch === "[" || ch === '"') {
      const end = skipQuoted(text, i);
      if (depth > 0) for (let k = i; k < end; k++) chars[k] = " ";
      i = end;
      continue;
    }
    if (ch === "(") {
      depth++;
      if (depth > 1) chars[i] = " ";
    } else if (ch === ")") {
      if (depth > 1) chars[i] = " ";
      if (depth > 0) depth--;
    } else if (depth > 0) {
      chars[i] = " ";
    }
    i++;
  }

  return chars.join("");
}

function blank(text: string, from: number, to: number): string {
  return text.slice(0, from) + " ".repeat(Math.max(0, to - from)) + text.slice(to);
}

function normalizeIdentifier(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/\]\]/g, "]");
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/""/g, '"');
  }
  return trimmed;
}

/** Reads `[a].[b].[c]`, `a.b`, `"a".b` … starting at `pos`. */
function readQualifiedName(text: string, pos: number): { parts: string[]; end: number } {
  const parts: string[] = [];
  let i = skipWhitespace(text, pos);
  let end = i;

  while (i < text.length) {
    const quotedEnd = skipQuoted(text, i);
    if (quotedEnd !== -1 && text.charAt(i) !== "'") {
      parts.push(normalizeIdentifier(text.slice(i, quotedEnd)));
      i = quotedEnd;
    } else {
      let j = i;
      while (j < text.length && !/[\s.(),;[\]"']/.test(text.charAt(j))) j++;
      // `db..table` has an empty schema part
      parts.push(text.slice(i, j));
      i = j;
    }
    end = i;

    const afterWs = skipWhitespace(text, i);
    if (text.charAt(afterWs) === ".") {
      i = skipWhitespace(text, afterWs + 1);
      continue;
    }
    break;
  }

  return { parts, end };
}

function toTableRef(parts: string[]): ParsedTableRef {
  const name = parts[parts.length - 1] ?? "";
  const schema = parts.length >= 2 ? parts[parts.length - 2] ?? "" : "";
  return schema
    ? { schema, name, qualifiedName: `${schema}.${name}` }
    : { name, qualifiedName: name };
}

function tableKey(ref: ParsedTableRef): string {
  return `${(ref.schema || DEFAULT_SCHEMA).toLowerCase()}.${ref.name.toLowerCase()}`;
}

function parseColumnList(list: string): string[] {
  return splitTopLevelItems(list)
    .map((item) => readQualifiedName(item, 0).parts.pop() ?? "")
    .filter(Boolean);
}

function findColumn(table: TableRecord, name: string): Column | undefined {
  const lower = name.toLowerCase();
  return table.columns.find((c) => c.name.toLowerCase() === lower);
}

// --- Expressions ------------------------------------------------------------

function stripOuterParens(value: string): string {
  let current = value.trim();
  while (current.startsWith("(") && findMatchingParen(current, 0) === current.length - 1) {
    current = current.slice(1, -1).trim();
  }
  return current;
}

/** Reads the expression following DEFAULT. Returns its raw text and end index. */
function readDefaultExpression(text: string, pos: number): { raw: string; end: number } {
  const start = skipWhitespace(text, pos);
  const ch = text.charAt(start);

  if (ch === "(") {
    const close = findMatchingParen(text, start);
    const end = close === -1 ? text.length : close + 1;
    return { raw: text.slice(start, end), end };
  }

  if (ch === "'" || (/^N'/i.test(text.slice(start, start + 2)))) {
    const quoteIndex = ch === "'" ? start : start + 1;
    const end = skipQuoted(text, quoteIndex);
    return { raw: text.slice(start, end), end };
  }

  const nextValue = /^NEXT\s+VALUE\s+FOR\s+/i.exec(text.slice(start));
  if (nextValue) {
    const name = readQualifiedName(text, start + nextValue[0].length);
    return { raw: text.slice(start, name.end), end: name.end };
  }

  let end = start;
  while (end < text.length && !/[\s,()]/.test(text.charAt(end))) end++;
  // Function call: getdate(), newid ()
  const afterWs = skipWhitespace(text, end);
  if (text.charAt(afterWs) === "(" && end > start) {
    const close = findMatchingParen(text, afterWs);
    end = close === -1 ? text.length : close + 1;
  }
  return { raw: text.slice(start, end), end };
}

function normalizeDefault(raw: string): string | number | null {
  const value = stripOuterParens(raw);
  if (/^NULL$/i.test(value)) return null;
  if (/^-?\d+(\.\d+)?$/.test(value)) return parseFloat(value);

  const quoteIndex = /^N'/i.test(value) ? 1 : value.startsWith("'") ? 0 : -1;
  if (quoteIndex !== -1 && skipQuoted(value, quoteIndex) === value.length) {
    return value.slice(quoteIndex + 1, -1).replace(/''/g, "'");
  }
  return value;
}

function parseStringLiteral(raw: string): string | null {
  const value = raw.trim();
  if (/^NULL$/i.test(value)) return null;
  const quoteIndex = /^N'/i.test(value) ? 1 : value.startsWith("'") ? 0 : -1;
  // AdventureWorks passes object names as identifiers: N'TABLE', [Document]
  if (quoteIndex === -1) return normalizeIdentifier(value);
  const end = skipQuoted(value, quoteIndex);
  return value.slice(quoteIndex + 1, end - 1).replace(/''/g, "'");
}

function parseReferentialActions(masked: string): { onDelete?: string; onUpdate?: string } {
  const result: { onDelete?: string; onUpdate?: string } = {};
  const actions = "(CASCADE|SET\\s+NULL|SET\\s+DEFAULT|NO\\s+ACTION)";
  const del = new RegExp(`\\bON\\s+DELETE\\s+${actions}`, "i").exec(masked);
  const upd = new RegExp(`\\bON\\s+UPDATE\\s+${actions}`, "i").exec(masked);
  if (del?.[1]) result.onDelete = del[1].toUpperCase().replace(/\s+/g, " ");
  if (upd?.[1]) result.onUpdate = upd[1].toUpperCase().replace(/\s+/g, " ");
  return result;
}

/**
 * Parses `REFERENCES target [(cols)] [ON DELETE …] [ON UPDATE …]`.
 * `pos` is the index just past the REFERENCES keyword.
 */
function parseReferencesClause(
  text: string,
  pos: number
): { target: ParsedTableRef; columns: string[]; onDelete?: string; onUpdate?: string } {
  const name = readQualifiedName(text, pos);
  const target = toTableRef(name.parts);
  let columns: string[] = [];
  let rest = text.slice(name.end);

  const open = skipWhitespace(text, name.end);
  if (text.charAt(open) === "(") {
    const close = findMatchingParen(text, open);
    if (close !== -1) {
      columns = parseColumnList(text.slice(open + 1, close));
      rest = text.slice(close + 1);
    }
  }

  return { target, columns, ...parseReferentialActions(maskNested(rest)) };
}

// --- Column and constraint parsing ------------------------------------------

function parseTypeArguments(
  baseType: string,
  args: string | undefined
): { type: string; length?: number; precision?: number; scale?: number } {
  if (args === undefined) {
    if (baseType === "DECIMAL" || baseType === "NUMERIC") {
      return { type: baseType, precision: 18, scale: 0 };
    }
    // CHAR, VARCHAR, … without a length are 1 character wide in a column definition
    if (LENGTH_TYPES.includes(baseType)) return { type: baseType, length: 1 };
    return { type: baseType };
  }

  if (/^\s*max\s*$/i.test(args)) {
    return MAX_CAPABLE_TYPES.includes(baseType)
      ? { type: `${baseType}(MAX)` }
      : { type: baseType };
  }

  const numbers = args
    .split(",")
    .map((p) => parseInt(p.trim(), 10))
    .filter((p) => !Number.isNaN(p));
  const first = numbers[0];
  if (first === undefined) return { type: baseType };

  if (baseType === "DECIMAL" || baseType === "NUMERIC") {
    return { type: baseType, precision: first, scale: numbers[1] ?? 0 };
  }
  if (FRACTIONAL_TYPES.includes(baseType)) return { type: baseType, precision: first };
  return { type: baseType, length: first };
}

function readColumnType(
  text: string,
  pos: number
): { type: string; length?: number; precision?: number; scale?: number; end: number } {
  const start = skipWhitespace(text, pos);
  let baseType = "";
  let end = start;

  const multiWord = MULTI_WORD_TYPES.find(([pattern]) => pattern.test(text.slice(start)));
  if (multiWord) {
    const match = multiWord[0].exec(text.slice(start));
    baseType = multiWord[1];
    end = start + (match?.[0].length ?? 0);
  } else {
    // [int], [dbo].[MyAliasType], sys.geography — the last part is the type name
    const name = readQualifiedName(text, start);
    baseType = (name.parts[name.parts.length - 1] ?? "").toUpperCase();
    end = name.end;
  }

  baseType = TYPE_SYNONYMS[baseType] ?? baseType;

  let args: string | undefined;
  const open = skipWhitespace(text, end);
  if (text.charAt(open) === "(") {
    const close = findMatchingParen(text, open);
    if (close !== -1) {
      args = text.slice(open + 1, close);
      end = close + 1;
    }
  }

  if (baseType === "SYSNAME") {
    return { type: "NVARCHAR", length: 128, end };
  }
  return { ...parseTypeArguments(baseType, args), end };
}

function parseColumnDefinition(
  item: string,
  table: TableRecord,
  ctx: ParserContext
): Column | null {
  const nameRes = readQualifiedName(item, 0);
  const name = nameRes.parts[nameRes.parts.length - 1] ?? "";
  if (!name) return null;

  const afterName = item.slice(nameRes.end);

  // Computed column: [Total] AS ([Qty] * [Price]) PERSISTED
  const computed = /^\s*AS\b/i.exec(afterName);
  if (computed) {
    let expression = afterName.slice(computed[0].length);
    const persisted = /\bPERSISTED\b/i.exec(maskNested(expression));
    if (persisted) expression = expression.slice(0, persisted.index);
    return {
      id: uuid(),
      name,
      type: "COMPUTED",
      nullable: true,
      pk: false,
      isGenerated: true,
      generatedExpression: stripOuterParens(expression),
      generatedType: persisted ? "STORED" : "VIRTUAL",
      comment: "",
    };
  }

  const typeRes = readColumnType(afterName, 0);
  if (!typeRes.type) return null;

  let rest = afterName.slice(typeRes.end);
  let masked = maskNested(rest);
  const blankRange = (from: number, to: number) => {
    rest = blank(rest, from, to);
    masked = blank(masked, from, to);
  };

  // [CONSTRAINT name] DEFAULT expr
  let defaultValue: string | number | null | undefined;
  const defaultMatch = /(?:\bCONSTRAINT\s*(?:\[[^\]]*\]|"[^"]*"|\S+)\s*)?\bDEFAULT\b/i.exec(masked);
  if (defaultMatch) {
    const exprStart = defaultMatch.index + defaultMatch[0].length;
    const expr = readDefaultExpression(rest, exprStart);
    defaultValue = normalizeDefault(expr.raw);
    blankRange(defaultMatch.index, expr.end);
  }

  // [CONSTRAINT name] CHECK [NOT FOR REPLICATION] (expr)
  const checkMatch =
    /(?:\bCONSTRAINT\s*(\[[^\]]*\]|"[^"]*"|\S+)\s*)?\bCHECK\b(?:\s+NOT\s+FOR\s+REPLICATION)?\s*\(/i.exec(masked);
  if (checkMatch) {
    const open = checkMatch.index + checkMatch[0].length - 1;
    const close = findMatchingParen(rest, open);
    if (close !== -1) {
      table.checkConstraints.push({
        name: checkMatch[1] ? normalizeIdentifier(checkMatch[1]) : `CK_${table.ref.name}_${name}`,
        expression: stripOuterParens(rest.slice(open + 1, close)),
      });
      blankRange(checkMatch.index, close + 1);
    }
  }

  // [CONSTRAINT name] [FOREIGN KEY] REFERENCES target [(col)]
  const refMatch =
    /(?:\bCONSTRAINT\s*(\[[^\]]*\]|"[^"]*"|\S+)\s*)?(?:\bFOREIGN\s+KEY\s*)?\bREFERENCES\b/i.exec(masked);
  if (refMatch) {
    const ref = parseReferencesClause(rest, refMatch.index + refMatch[0].length);
    ctx.foreignKeys.push({
      sourceTable: table.ref,
      sourceColumns: [name],
      targetTable: ref.target,
      targetColumns: ref.columns.slice(0, 1),
      constraintName: refMatch[1]
        ? normalizeIdentifier(refMatch[1])
        : `FK_${table.ref.name}_${name}`,
      ...(ref.onDelete ? { onDelete: ref.onDelete } : {}),
      ...(ref.onUpdate ? { onUpdate: ref.onUpdate } : {}),
    });
    blankRange(refMatch.index, rest.length);
  }

  const isPrimaryKey = /\bPRIMARY\s+KEY\b/i.test(masked);
  const isAutoIncrement = /\bIDENTITY\b/i.test(masked);
  const isNotNull = /\bNOT\s+NULL\b/i.test(masked);
  const isUnique = /\bUNIQUE\b/i.test(masked);
  const collateMatch = /\bCOLLATE\s+(\S+)/i.exec(masked);

  const column: Column = {
    id: uuid(),
    name,
    type: typeRes.type,
    length: typeRes.length ?? 0,
    precision: typeRes.precision ?? 0,
    scale: typeRes.scale ?? 0,
    nullable: !isNotNull && !isPrimaryKey && !isAutoIncrement,
    pk: isPrimaryKey,
    isAutoIncrement,
    isUnique,
    isUnsigned: false,
    defaultValue,
    comment: "",
  };
  if (collateMatch?.[1]) column.collation = collateMatch[1];
  return column;
}

/** Splits an optional leading `CONSTRAINT name` off a constraint definition. */
function splitConstraintName(item: string): { constraintName: string; body: string } {
  const match = /^CONSTRAINT(?=[\s["])\s*/i.exec(item);
  if (!match) return { constraintName: "", body: item };
  const name = readQualifiedName(item, match[0].length);
  return {
    constraintName: name.parts[name.parts.length - 1] ?? "",
    body: item.slice(name.end).trim(),
  };
}

function firstParenGroup(text: string): { content: string; end: number } | null {
  const masked = maskNested(text);
  const open = masked.indexOf("(");
  if (open === -1) return null;
  const close = findMatchingParen(text, open);
  if (close === -1) return null;
  return { content: text.slice(open + 1, close), end: close + 1 };
}

function addIndex(
  table: TableRecord,
  name: string,
  columnNames: string[],
  isUnique: boolean,
  type?: IndexType
): boolean {
  const columnIds = columnNames
    .map((n) => findColumn(table, n)?.id)
    .filter((id): id is string => !!id);
  if (columnIds.length === 0) return false;
  table.indices.push({
    id: uuid(),
    name,
    columns: columnIds,
    isUnique,
    type: type ?? (isUnique ? "UNIQUE" : "INDEX"),
  });
  return true;
}

/**
 * Applies PRIMARY KEY / UNIQUE / FOREIGN KEY / CHECK / INDEX definitions,
 * from either a CREATE TABLE body or an ALTER TABLE … ADD clause.
 * Returns false when `body` is not a table constraint.
 */
function applyTableConstraint(
  table: TableRecord,
  constraintName: string,
  body: string,
  ctx: ParserContext
): boolean {
  if (/^PRIMARY\s+KEY\b/i.test(body)) {
    const group = firstParenGroup(body);
    if (group) {
      parseColumnList(group.content).forEach((colName) => {
        const col = findColumn(table, colName);
        if (col) {
          col.pk = true;
          col.nullable = false;
        }
      });
    }
    return true;
  }

  if (/^UNIQUE\b/i.test(body)) {
    const group = firstParenGroup(body);
    if (group) {
      const colNames = parseColumnList(group.content);
      const only = colNames.length === 1 ? findColumn(table, colNames[0] ?? "") : undefined;
      if (only) {
        only.isUnique = true;
      } else {
        addIndex(
          table,
          constraintName || `UQ_${table.ref.name}_${colNames.join("_")}`,
          colNames,
          true
        );
      }
    }
    return true;
  }

  if (/^FOREIGN\s+KEY\b/i.test(body)) {
    const group = firstParenGroup(body);
    const refMatch = group ? /\bREFERENCES\b/i.exec(maskNested(body.slice(group.end))) : null;
    if (!group || !refMatch) {
      ctx.diagnostics.push({
        level: "warning",
        message: "Unrecognized FOREIGN KEY syntax",
        table: table.ref.name,
        detail: body.slice(0, 120),
      });
      return true;
    }
    const sourceColumns = parseColumnList(group.content);
    const ref = parseReferencesClause(body, group.end + refMatch.index + refMatch[0].length);
    ctx.foreignKeys.push({
      sourceTable: table.ref,
      sourceColumns,
      targetTable: ref.target,
      targetColumns: ref.columns,
      constraintName: constraintName || `FK_${table.ref.name}_${sourceColumns.join("_")}`,
      ...(ref.onDelete ? { onDelete: ref.onDelete } : {}),
      ...(ref.onUpdate ? { onUpdate: ref.onUpdate } : {}),
    });
    return true;
  }

  if (/^CHECK\b/i.test(body)) {
    const group = firstParenGroup(body);
    if (group) {
      table.checkConstraints.push({
        name: constraintName || `CK_${table.ref.name}_${table.checkConstraints.length + 1}`,
        expression: stripOuterParens(group.content),
      });
    }
    return true;
  }

  // Inline index: INDEX IX_Name [UNIQUE] [CLUSTERED | NONCLUSTERED] (cols)
  const inlineIndex = /^INDEX\b\s*/i.exec(body);
  if (inlineIndex) {
    const name = readQualifiedName(body, inlineIndex[0].length);
    const tail = body.slice(name.end);
    const group = firstParenGroup(tail);
    if (group) {
      addIndex(
        table,
        name.parts[name.parts.length - 1] ?? `IX_${table.ref.name}`,
        parseColumnList(group.content),
        /\bUNIQUE\b/i.test(maskNested(tail))
      );
    }
    return true;
  }

  // Temporal tables
  if (/^PERIOD\s+FOR\s+SYSTEM_TIME\b/i.test(body)) return true;

  // Graph edge constraints: CONNECTION ([Person] TO [City])
  if (/^CONNECTION\s*\(/i.test(body)) return true;

  return false;
}

function parseCreateTable(statement: string, ctx: ParserContext): TableRecord | null {
  const head = /^CREATE\s+TABLE\b\s*/i.exec(statement);
  if (!head) return null;

  const nameRes = readQualifiedName(statement, head[0].length);
  const ref = toTableRef(nameRes.parts);
  if (!ref.name) {
    ctx.diagnostics.push({
      level: "warning",
      message: "Unable to parse table name",
      detail: statement.slice(0, 120),
    });
    return null;
  }
  // Temporary tables are not part of the schema
  if (ref.name.startsWith("#")) return null;

  const table: TableRecord = {
    ref,
    columns: [],
    indices: [],
    checkConstraints: [],
    comment: "",
  };

  const open = skipWhitespace(statement, nameRes.end);
  const close = statement.charAt(open) === "(" ? findMatchingParen(statement, open) : -1;
  // Graph tables may have no columns of their own: CREATE TABLE likes AS EDGE
  const isGraphTable = /\bAS\s+(?:NODE|EDGE)\b/i.test(
    maskNested(statement.slice(close === -1 ? nameRes.end : close + 1))
  );
  if (close === -1) {
    if (statement.charAt(open) !== "(" && isGraphTable) return table;
    ctx.diagnostics.push({ level: "warning", message: "Missing table body", table: ref.name });
    return null;
  }

  const items = splitTopLevelItems(statement.slice(open + 1, close));
  const constraints: Array<{ constraintName: string; body: string }> = [];

  items.forEach((item) => {
    const split = splitConstraintName(item);
    if (
      split.constraintName ||
      /^(PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|CHECK|INDEX|PERIOD\s+FOR\s+SYSTEM_TIME)\b/i.test(split.body)
    ) {
      // Constraints are applied after all columns are known
      constraints.push(split);
      return;
    }

    // A column declared as just `timestamp` is named timestamp and has the timestamp type
    const column: Column | null = /^timestamp$/i.test(item.trim())
      ? {
          id: uuid(),
          name: item.trim(),
          type: "ROWVERSION",
          length: 0,
          precision: 0,
          scale: 0,
          nullable: false,
          pk: false,
          comment: "",
        }
      : parseColumnDefinition(item, table, ctx);
    if (column && findColumn(table, column.name)) {
      ctx.diagnostics.push({
        level: "warning",
        message: "Duplicate column ignored",
        table: ref.name,
        detail: column.name,
      });
    } else if (column) {
      table.columns.push(column);
    } else {
      ctx.diagnostics.push({
        level: "warning",
        message: "Unable to parse column definition",
        table: ref.name,
        detail: item.slice(0, 120),
      });
    }
  });

  constraints.forEach(({ constraintName, body }) => {
    if (!applyTableConstraint(table, constraintName, body, ctx)) {
      ctx.diagnostics.push({
        level: "warning",
        message: "Unrecognized table constraint",
        table: ref.name,
        detail: body.slice(0, 120),
      });
    }
  });

  if (table.columns.length === 0 && !isGraphTable) {
    ctx.diagnostics.push({ level: "warning", message: "Table has no columns", table: ref.name });
    return null;
  }

  return table;
}

// --- Statements applied after all tables are known ---------------------------

function applyAlterTable(
  statement: string,
  findTable: (ref: ParsedTableRef) => TableRecord | undefined,
  ctx: ParserContext
): void {
  const head = /^ALTER\s+TABLE\b\s*/i.exec(statement);
  if (!head) return;

  const nameRes = readQualifiedName(statement, head[0].length);
  const rest = statement.slice(nameRes.end).trim();
  const addMatch = /^(?:WITH\s+(?:NO)?CHECK\s+)?ADD\s+/i.exec(rest);
  const alterColumnMatch = /^ALTER\s+COLUMN\s+/i.exec(rest);
  // CHECK CONSTRAINT, DROP, SET (…), ENABLE TRIGGER … do not change the model
  if (!addMatch && !alterColumnMatch) return;

  const ref = toTableRef(nameRes.parts);
  const table = findTable(ref);

  // ALTER TABLE t ALTER COLUMN [Name] nvarchar(300) NOT NULL
  if (alterColumnMatch) {
    if (!table) return;
    const scratch: TableRecord = { ...table, checkConstraints: [] };
    const changed = parseColumnDefinition(
      rest.slice(alterColumnMatch[0].length),
      scratch,
      { diagnostics: [], foreignKeys: [], skippedViews: new Set() }
    );
    const existing = changed ? findColumn(table, changed.name) : undefined;
    if (changed && existing && !changed.isGenerated) {
      existing.type = changed.type;
      existing.length = changed.length ?? 0;
      existing.precision = changed.precision ?? 0;
      existing.scale = changed.scale ?? 0;
      if (!existing.pk) existing.nullable = changed.nullable ?? true;
    }
    return;
  }
  if (!addMatch) return;
  if (!table) {
    ctx.diagnostics.push({
      level: "warning",
      message: "ALTER TABLE references unknown table",
      detail: ref.qualifiedName,
    });
    return;
  }

  splitTopLevelItems(rest.slice(addMatch[0].length)).forEach((item) => {
    const { constraintName, body } = splitConstraintName(item);

    // [CONSTRAINT name] DEFAULT expr FOR column [WITH VALUES]
    const defaultMatch = /^DEFAULT\b/i.exec(body);
    if (defaultMatch) {
      const expr = readDefaultExpression(body, defaultMatch[0].length);
      const forMatch = /^\s*FOR\s+/i.exec(body.slice(expr.end));
      if (forMatch) {
        const colName = readQualifiedName(body, expr.end + forMatch[0].length).parts.pop() ?? "";
        const col = findColumn(table, colName);
        if (col) col.defaultValue = normalizeDefault(expr.raw);
      }
      return;
    }

    if (applyTableConstraint(table, constraintName, body, ctx)) return;
    if (constraintName) return;

    // ALTER TABLE t ADD [NewColumn] int NULL
    const column = parseColumnDefinition(body, table, ctx);
    if (column && !findColumn(table, column.name)) table.columns.push(column);
  });
}

function applyCreateIndex(
  statement: string,
  findTable: (ref: ParsedTableRef) => TableRecord | undefined,
  ctx: ParserContext
): void {
  const head =
    /^CREATE\s+(UNIQUE\s+)?(?:(?:NON)?CLUSTERED\s+)?(?:COLUMNSTORE\s+)?(SPATIAL\s+|FULLTEXT\s+|PRIMARY\s+XML\s+|XML\s+)?INDEX\b\s*/i.exec(
      statement
    );
  if (!head) return;

  const kind = (head[2] ?? "").trim().toUpperCase();
  if (kind.includes("XML")) return;

  // CREATE FULLTEXT INDEX ON table (…) has no index name
  let indexName = "";
  let pos = head[0].length;
  if (!/^ON\b/i.test(statement.slice(pos))) {
    const nameRes = readQualifiedName(statement, pos);
    indexName = nameRes.parts[nameRes.parts.length - 1] ?? "";
    pos = nameRes.end;
  }

  const onMatch = /^\s*ON\b\s*/i.exec(statement.slice(pos));
  if (!onMatch) return;
  const tableRes = readQualifiedName(statement, pos + onMatch[0].length);
  const ref = toTableRef(tableRes.parts);

  const open = skipWhitespace(statement, tableRes.end);
  // A clustered columnstore index has no column list
  if (statement.charAt(open) !== "(") return;
  const close = findMatchingParen(statement, open);
  if (close === -1) return;

  const table = findTable(ref);
  if (!table) {
    if (ctx.skippedViews.has(tableKey(ref))) return;
    ctx.diagnostics.push({
      level: "warning",
      message: "Index references unknown table",
      detail: `${indexName || "(unnamed)"} ON ${ref.qualifiedName}`,
    });
    return;
  }

  const isUnique = !!head[1];
  const type: IndexType =
    kind === "SPATIAL" ? "SPATIAL" : kind === "FULLTEXT" ? "FULLTEXT" : isUnique ? "UNIQUE" : "INDEX";
  const columnNames = parseColumnList(statement.slice(open + 1, close));
  const added = addIndex(
    table,
    indexName || `${kind === "FULLTEXT" ? "FT" : "IX"}_${table.ref.name}`,
    columnNames,
    isUnique,
    type
  );
  if (!added) {
    ctx.diagnostics.push({
      level: "warning",
      message: "Index columns not found",
      table: table.ref.name,
      detail: indexName,
    });
  }
}

const DESCRIPTION_PROPERTIES = new Set([
  "ms_description",
  "table_description",
  "column_description",
  "description",
]);

const EXTENDED_PROPERTY_PARAMS = [
  "name",
  "value",
  "level0type",
  "level0name",
  "level1type",
  "level1name",
  "level2type",
  "level2name",
];

/** Reads table and column descriptions from sp_addextendedproperty calls. */
function applyExtendedProperty(
  statement: string,
  findTable: (ref: ParsedTableRef) => TableRecord | undefined
): void {
  const head =
    /^EXEC(?:UTE)?\s+(?:(?:\[\w+\]|\w+)\s*\.\s*)*\[?sp_addextendedproperty\]?\s*/i.exec(statement);
  if (!head) return;

  const params: Record<string, string | null> = {};
  splitTopLevelItems(statement.slice(head[0].length)).forEach((arg, index) => {
    const named = /^@(\w+)\s*=\s*([\s\S]*)$/.exec(arg);
    const key = named?.[1] ? named[1].toLowerCase() : EXTENDED_PROPERTY_PARAMS[index];
    if (key) params[key] = parseStringLiteral(named?.[2] ?? arg);
  });

  const propertyName = (params.name ?? "").toLowerCase();
  if (!DESCRIPTION_PROPERTIES.has(propertyName)) return;
  if ((params.level1type ?? "").toUpperCase() !== "TABLE" || !params.level1name) return;

  const schema = (params.level0type ?? "").toUpperCase() === "SCHEMA" ? params.level0name : null;
  const table = findTable(
    schema
      ? { schema, name: params.level1name, qualifiedName: `${schema}.${params.level1name}` }
      : { name: params.level1name, qualifiedName: params.level1name }
  );
  if (!table) return;

  const value = params.value ?? "";
  const level2type = (params.level2type ?? "").toUpperCase();
  if (level2type === "COLUMN" && params.level2name) {
    const column = findColumn(table, params.level2name);
    if (column) column.comment = value;
  } else if (!level2type) {
    table.comment = value;
  }
}

function determineRelationshipComposite(
  sourceColumns: Column[],
  targetColumns: Column[],
  sourceTable: TableRecord,
  targetTable: TableRecord
): string {
  const sourceIds = new Set(sourceColumns.map((c) => c.id));
  const targetIds = new Set(targetColumns.map((c) => c.id));

  const hasUniqueIndexFor = (table: TableRecord, ids: Set<string>): boolean =>
    table.indices.some(
      (idx) =>
        !!idx.isUnique &&
        idx.columns.length === ids.size &&
        idx.columns.every((cid) => ids.has(cid))
    );

  const isWholePrimaryKey = (table: TableRecord, ids: Set<string>): boolean => {
    const pkCols = table.columns.filter((c) => c.pk).map((c) => c.id);
    return pkCols.length > 0 && pkCols.length === ids.size && pkCols.every((id) => ids.has(id));
  };

  const isSourceUnique =
    (sourceColumns.length === 1 && !!sourceColumns[0]?.isUnique) ||
    isWholePrimaryKey(sourceTable, sourceIds) ||
    hasUniqueIndexFor(sourceTable, sourceIds);

  const isTargetUnique =
    (targetColumns.length === 1 && !!targetColumns[0]?.isUnique) ||
    isWholePrimaryKey(targetTable, targetIds) ||
    hasUniqueIndexFor(targetTable, targetIds);

  if (isSourceUnique && isTargetUnique) return DbRelationship.ONE_TO_ONE;
  return DbRelationship.MANY_TO_ONE;
}

type DeferredKind = "alter" | "index" | "property";

type ClassifiedStatement =
  | { kind: "table"; text: string }
  | { kind: "deferred"; deferredKind: DeferredKind; text: string }
  | { kind: "skip"; object: string; restOfBatch: boolean; name?: ParsedTableRef };

function classifyStatement(statement: string): ClassifiedStatement | null {
  if (/^CREATE\s+TABLE\b/i.test(statement)) return { kind: "table", text: statement };
  if (/^ALTER\s+TABLE\b/i.test(statement)) {
    return { kind: "deferred", deferredKind: "alter", text: statement };
  }
  if (/^CREATE\s+(?:[A-Z]+\s+){0,3}INDEX\b/i.test(statement)) {
    return { kind: "deferred", deferredKind: "index", text: statement };
  }
  if (/^EXEC(?:UTE)?\s+(?:(?:\[\w+\]|\w+)\s*\.\s*)*\[?sp_addextendedproperty\b/i.test(statement)) {
    return { kind: "deferred", deferredKind: "property", text: statement };
  }

  // These must be the only statement in their batch, and their bodies hold arbitrary SQL
  const routine = /^(?:CREATE|ALTER)\s+(?:OR\s+ALTER\s+)?(VIEW|PROC|PROCEDURE|FUNCTION|TRIGGER)\b/i.exec(
    statement
  );
  if (routine?.[1]) {
    const name = toTableRef(readQualifiedName(statement, routine[0].length).parts);
    return { kind: "skip", object: routine[1].toUpperCase(), restOfBatch: true, name };
  }

  const other = /^CREATE\s+(SEQUENCE|TYPE|SYNONYM)\b/i.exec(statement);
  if (other?.[1]) return { kind: "skip", object: other[1].toUpperCase(), restOfBatch: false };

  return null;
}

export async function parseMsSqlDdlAsync(
  ddl: string,
  onProgress?: (progress: number, label?: string) => void,
  reorganizeAfterImport: boolean = false,
  /** Cancels the import; it then throws ImportCancelledError. */
  signal?: AbortSignal,
): Promise<Diagram["data"]> {
  const yieldNow = createYielder(signal);
  const diagnostics: Diagnostic[] = [];
  const ctx: ParserContext = { diagnostics, foreignKeys: [], skippedViews: new Set() };

  const tableStatements: string[] = [];
  const deferred: Array<{ kind: DeferredKind; text: string }> = [];
  const skippedObjects = new Map<string, number>();

  const cleaned = stripComments(ddl);
  for (const batch of splitBatches(cleaned)) {
    for (const statement of splitStatements(batch)) {
      const classified = classifyStatement(statement);
      if (!classified) continue;

      if (classified.kind === "skip") {
        const label = SKIPPED_OBJECT_LABELS[classified.object] ?? classified.object.toLowerCase();
        skippedObjects.set(label, (skippedObjects.get(label) ?? 0) + 1);
        if (classified.object === "VIEW" && classified.name) {
          ctx.skippedViews.add(tableKey(classified.name));
        }
        if (classified.restOfBatch) break;
        continue;
      }

      if (classified.kind === "table") tableStatements.push(classified.text);
      else deferred.push({ kind: classified.deferredKind, text: classified.text });
    }
  }

  // Pass 1: tables
  const tables: TableRecord[] = [];
  const tablesByKey = new Map<string, TableRecord>();
  const total = tableStatements.length || 1;

  for (let statementIndex = 0; statementIndex < tableStatements.length; statementIndex++) {
    const table = parseCreateTable(tableStatements[statementIndex] ?? "", ctx);
    if (table) {
      const key = tableKey(table.ref);
      if (tablesByKey.has(key)) {
        diagnostics.push({
          level: "warning",
          message: "Duplicate table definition ignored",
          table: table.ref.qualifiedName,
        });
      } else {
        tablesByKey.set(key, table);
        tables.push(table);
      }
    }

    if (onProgress) {
      const pct = Math.round(((statementIndex + 1) / total) * 100);
      onProgress(pct, `Parsed ${statementIndex + 1}/${total} tables`);
    }
    // Yield to the event loop to keep UI responsive
    await yieldNow();
  }

  const findTable = (ref: ParsedTableRef): TableRecord | undefined => {
    const exact = tablesByKey.get(tableKey(ref));
    if (exact || ref.schema) return exact;
    // Unqualified name: accept a table in another schema if it is the only match
    const lower = ref.name.toLowerCase();
    const matches = tables.filter((t) => t.ref.name.toLowerCase() === lower);
    return matches.length === 1 ? matches[0] : undefined;
  };

  // Pass 2: constraints, indexes and descriptions added after the tables
  deferred.forEach(({ kind, text }) => {
    if (kind === "alter") applyAlterTable(text, findTable, ctx);
    else if (kind === "index") applyCreateIndex(text, findTable, ctx);
    else applyExtendedProperty(text, findTable);
  });

  // Build nodes on a simple grid, shortest column first
  const NUM_COLUMNS = Math.min(Math.max(Math.ceil(Math.sqrt(tables.length * 1.5)), 4), 8);
  const CARD_WIDTH = 288;
  const X_GAP = 32;
  const Y_GAP = 32;
  const columnYOffset: number[] = Array(NUM_COLUMNS).fill(20);
  const estimateHeight = (columnCount: number) => 60 + columnCount * 28;

  const findMinHeightColumn = () => {
    let minHeight = columnYOffset[0] ?? 0;
    let minIndex = 0;
    for (let i = 1; i < NUM_COLUMNS; i++) {
      const height = columnYOffset[i] ?? 0;
      if (height < minHeight) {
        minHeight = height;
        minIndex = i;
      }
    }
    return minIndex;
  };

  const nodes: AppNode[] = [];
  const nodeByTable = new Map<TableRecord, AppNode>();

  tables.forEach((table, tableIndex) => {
    const colIndex = findMinHeightColumn();
    const x = colIndex * (CARD_WIDTH + X_GAP);
    const y = columnYOffset[colIndex] ?? 0;

    const node: AppNode = {
      id: uuid(),
      type: "table",
      position: { x, y },
      data: {
        label: table.ref.name,
        columns: table.columns,
        indices: table.indices,
        comment: table.comment,
        checkConstraints: table.checkConstraints,
        color: tableColors[tableIndex % tableColors.length] || "",
        order: tableIndex,
        qualifiedName: table.ref.qualifiedName,
        ...(table.ref.schema ? { schema: table.ref.schema } : {}),
      },
    };
    nodes.push(node);
    nodeByTable.set(table, node);
    columnYOffset[colIndex] =
      (columnYOffset[colIndex] ?? 0) + estimateHeight(table.columns.length) + Y_GAP;
  });

  const seenForeignKeys = new Set<string>();
  const edges: AppEdge[] = ctx.foreignKeys.flatMap((fk) => {
    const sourceTable = findTable(fk.sourceTable);
    const targetTable = findTable(fk.targetTable);
    const sourceNode = sourceTable ? nodeByTable.get(sourceTable) : undefined;
    const targetNode = targetTable ? nodeByTable.get(targetTable) : undefined;
    if (!sourceTable || !targetTable || !sourceNode || !targetNode) {
      diagnostics.push({
        level: "warning",
        message: "FK references unknown table",
        detail: `${fk.sourceTable.qualifiedName} -> ${fk.targetTable.qualifiedName}`,
      });
      return [];
    }

    // REFERENCES target without a column list points at the target's primary key
    const targetColumnNames =
      fk.targetColumns.length > 0
        ? fk.targetColumns
        : targetTable.columns.filter((c) => c.pk).map((c) => c.name);

    const sourceCols = fk.sourceColumns
      .map((name) => findColumn(sourceTable, name))
      .filter((c): c is Column => !!c);
    const targetCols = targetColumnNames
      .map((name) => findColumn(targetTable, name))
      .filter((c): c is Column => !!c);

    if (
      sourceCols.length === 0 ||
      sourceCols.length !== fk.sourceColumns.length ||
      targetCols.length !== sourceCols.length
    ) {
      diagnostics.push({
        level: "warning",
        message: "FK columns not found",
        detail: fk.constraintName,
      });
      return [];
    }

    const signature = `${sourceNode.id}|${targetNode.id}|${sourceCols.map((c) => c.id).join(",")}|${targetCols
      .map((c) => c.id)
      .join(",")}`;
    if (seenForeignKeys.has(signature)) return [];
    seenForeignKeys.add(signature);

    const relationship = determineRelationshipComposite(
      sourceCols,
      targetCols,
      sourceTable,
      targetTable
    );
    const sourceNames = sourceCols.map((c) => c.name);
    const targetNames = targetCols.map((c) => c.name);

    return sourceCols.map((sc, i): AppEdge => {
      const tc = targetCols[i];
      const edgeData: EdgeData = {
        relationship,
        constraintName: fk.constraintName,
        sourceColumns: sourceNames,
        targetColumns: targetNames,
        isComposite: sourceNames.length > 1,
        ...(fk.onDelete ? { onDelete: fk.onDelete } : {}),
        ...(fk.onUpdate ? { onUpdate: fk.onUpdate } : {}),
      };
      return {
        id: uuid(),
        source: sourceNode.id,
        target: targetNode.id,
        sourceHandle: `${sc.id}-right-source`,
        targetHandle: `${tc?.id}-left-target`,
        type: "custom",
        data: edgeData,
      };
    });
  });

  if (skippedObjects.size > 0) {
    const summary = Array.from(skippedObjects.entries())
      .map(([label, count]) => `${count} ${label}${count === 1 ? "" : "s"}`)
      .join(", ");
    diagnostics.unshift({
      level: "info",
      message: `Skipped ${summary}`,
      detail: "only tables, keys, indexes and descriptions are imported",
    });
  }

  const notes: AppNoteNode[] = [];
  if (diagnostics.length > 0) {
    const text = diagnostics
      .map(
        (d) =>
          `${d.level.toUpperCase()}: ${d.message}${d.table ? ` [${d.table}]` : ""}${d.detail ? ` - ${d.detail}` : ""}`
      )
      .join("\n");
    notes.push({
      id: uuid(),
      type: "note",
      position: { x: 20, y: 20 },
      data: { text, color: "#fde68a" },
    });
  }

  let finalResult = {
    nodes,
    edges,
    notes,
    zones: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    isLocked: false,
  };

  // Apply relationship-based reorganization if requested
  if (reorganizeAfterImport && nodes.length > 0) {
    const organizedNodes = organizeTablesByRelationships(nodes, edges);
    finalResult = { ...finalResult, nodes: organizedNodes };
  }

  return finalResult;
}
