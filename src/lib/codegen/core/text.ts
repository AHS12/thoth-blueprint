// String literal and timestamp helpers shared by every code generator.

/** A single-quoted string literal for PHP, TypeScript or Python. */
export function sq(value: string): string {
  return `'${value
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")}'`;
}

/** A double-quoted string literal valid in TypeScript, Go and Rust. */
export function dq(value: string): string {
  return `"${value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t")}"`;
}

/** A Go raw string or Rust-friendly backtick-free literal for SQL: prefers `...` in Go. */
export function goRawString(value: string): string {
  return value.includes("`") ? dq(value) : `\`${value}\``;
}

/** A JavaScript template literal body (escapes backticks and ${). */
export function templateLiteral(value: string): string {
  return `\`${value.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${")}\``;
}

/** A PHP single-quoted string with SQL, kept readable. */
export function phpSql(value: string): string {
  return sq(value);
}

export interface TimestampParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
}

export function timestampParts(date: Date = new Date()): TimestampParts {
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    year: String(date.getFullYear()),
    month: pad(date.getMonth() + 1),
    day: pad(date.getDate()),
    hour: pad(date.getHours()),
    minute: pad(date.getMinutes()),
    second: pad(date.getSeconds()),
  };
}

/** YYYYMMDDHHMMSS */
export function compactTimestamp(date: Date = new Date()): string {
  const t = timestampParts(date);
  return `${t.year}${t.month}${t.day}${t.hour}${t.minute}${t.second}`;
}

/** Adds `seconds` to a date, so a series of migrations keeps a strict order. */
export function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1000);
}

/** Indents every non-empty line of `text`. */
export function indent(text: string, prefix: string): string {
  return text
    .split("\n")
    .map((line) => (line.length > 0 ? prefix + line : line))
    .join("\n");
}

/** Joins non-empty lines. */
export function lines(...parts: Array<string | false | null | undefined>): string {
  return parts.filter((p): p is string => typeof p === "string").join("\n");
}
