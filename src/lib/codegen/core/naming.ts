// Identifier helpers shared by every code generator.

/** Splits "UserProfile", "user_profiles", "user-profile id" into lower-case words. */
export function splitWords(input: string): string[] {
  return input
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

export function toPascalCase(input: string): string {
  return splitWords(input)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
}

export function toCamelCase(input: string): string {
  const pascal = toPascalCase(input);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

export function toSnakeCase(input: string): string {
  return splitWords(input).join("_");
}

const IRREGULAR_PLURALS: Record<string, string> = {
  person: "people",
  man: "men",
  woman: "women",
  child: "children",
  tooth: "teeth",
  foot: "feet",
  mouse: "mice",
  goose: "geese",
};
const IRREGULAR_SINGULARS = Object.fromEntries(
  Object.entries(IRREGULAR_PLURALS).map(([s, p]) => [p, s])
);
const UNCOUNTABLE = new Set([
  "data",
  "equipment",
  "information",
  "metadata",
  "media",
  "news",
  "series",
  "species",
  "status",
  "settings",
]);

function applyCase(source: string, word: string): string {
  if (source === source.toUpperCase() && /[A-Z]/.test(source)) return word.toUpperCase();
  if (source.charAt(0) === source.charAt(0).toUpperCase()) {
    return word.charAt(0).toUpperCase() + word.slice(1);
  }
  return word;
}

/** English singular of the last word: "user_profiles" -> "user_profile". */
export function singularize(input: string): string {
  const match = input.match(/^(.*?)([A-Za-z]+)$/);
  if (!match) return input;
  const prefix = match[1] ?? "";
  const last = match[2] ?? "";
  const lower = last.toLowerCase();
  let singular = lower;
  if (UNCOUNTABLE.has(lower)) singular = lower;
  else if (IRREGULAR_SINGULARS[lower]) singular = IRREGULAR_SINGULARS[lower] ?? lower;
  else if (/[^aeiou]ies$/.test(lower)) singular = lower.slice(0, -3) + "y";
  else if (/(ss|x|z|ch|sh)es$/.test(lower)) singular = lower.slice(0, -2);
  else if (/ses$/.test(lower)) singular = lower.slice(0, -1);
  else if (/[^s]s$/.test(lower)) singular = lower.slice(0, -1);
  return prefix + applyCase(last, singular);
}

/** English plural of the last word: "category" -> "categories". */
export function pluralize(input: string): string {
  const match = input.match(/^(.*?)([A-Za-z]+)$/);
  if (!match) return input;
  const prefix = match[1] ?? "";
  const last = match[2] ?? "";
  const lower = last.toLowerCase();
  let plural = lower;
  if (UNCOUNTABLE.has(lower)) plural = lower;
  else if (IRREGULAR_PLURALS[lower]) plural = IRREGULAR_PLURALS[lower] ?? lower;
  else if (/[^aeiou]y$/.test(lower)) plural = lower.slice(0, -1) + "ies";
  else if (/(s|x|z|ch|sh)$/.test(lower)) plural = lower + "es";
  else plural = lower + "s";
  return prefix + applyCase(last, plural);
}

/** Class/struct name for a table: "user_profiles" -> "UserProfile". */
export function toModelName(tableName: string): string {
  const name = toPascalCase(singularize(toSnakeCase(tableName) || tableName));
  return name || "Model";
}

/** Database identifier for a table when the generator normalizes names to snake_case. */
export function toSnakeIdentifier(name: string): string {
  return toSnakeCase(name) || name;
}

/**
 * Makes `name` a valid identifier: prefixes a leading digit and avoids reserved words.
 * `reserved` must be lower-case unless `caseSensitive` is true.
 */
export function safeIdentifier(
  name: string,
  reserved: ReadonlySet<string>,
  caseSensitive = true
): string {
  let id = name.replace(/[^A-Za-z0-9_]/g, "_");
  if (!id) id = "_";
  if (/^[0-9]/.test(id)) id = `_${id}`;
  const key = caseSensitive ? id : id.toLowerCase();
  return reserved.has(key) ? `${id}_` : id;
}

/** Returns a name not already in `used`, adding a numeric suffix if needed, and records it. */
export function uniqueName(name: string, used: Set<string>): string {
  let candidate = name;
  let n = 2;
  while (used.has(candidate)) candidate = `${name}${n++}`;
  used.add(candidate);
  return candidate;
}

/** Model class names per table id: singular PascalCase, unique, not a reserved word. */
export function modelClassNames(
  tables: ReadonlyArray<{ id: string; name: string }>,
  reserved: ReadonlySet<string>,
  caseSensitive = false
): Map<string, string> {
  const used = new Set<string>();
  const names = new Map<string, string>();
  for (const t of tables) {
    names.set(t.id, uniqueName(safeIdentifier(toModelName(t.name), reserved, caseSensitive), used));
  }
  return names;
}

export const TS_RESERVED = new Set([
  "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do",
  "else", "enum", "export", "extends", "false", "finally", "for", "function", "if", "import", "in",
  "instanceof", "new", "null", "return", "super", "switch", "this", "throw", "true", "try",
  "typeof", "var", "void", "while", "with", "yield", "let", "static", "implements", "interface",
  "package", "private", "protected", "public", "await",
]);

export const GO_RESERVED = new Set([
  "break", "case", "chan", "const", "continue", "default", "defer", "else", "fallthrough", "for",
  "func", "go", "goto", "if", "import", "interface", "map", "package", "range", "return", "select",
  "struct", "switch", "type", "var",
]);

export const RUST_RESERVED = new Set([
  "as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum", "extern",
  "false", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub",
  "ref", "return", "self", "static", "struct", "super", "trait", "true", "type", "unsafe", "use",
  "where", "while", "abstract", "become", "box", "do", "final", "macro", "override", "priv",
  "typeof", "unsized", "virtual", "yield", "try", "gen",
]);

/** PHP class names that cannot be declared (case-insensitive). */
export const PHP_RESERVED_CLASS = new Set([
  "abstract", "and", "array", "as", "break", "callable", "case", "catch", "class", "clone", "const",
  "continue", "declare", "default", "do", "echo", "else", "elseif", "empty", "enddeclare", "endfor",
  "endforeach", "endif", "endswitch", "endwhile", "enum", "eval", "exit", "extends", "final",
  "finally", "fn", "for", "foreach", "function", "global", "goto", "if", "implements", "include",
  "instanceof", "insteadof", "interface", "isset", "list", "match", "namespace", "new", "or",
  "print", "private", "protected", "public", "readonly", "require", "return", "static", "switch",
  "throw", "trait", "try", "unset", "use", "var", "while", "xor", "yield", "int", "float", "bool",
  "string", "true", "false", "null", "void", "iterable", "object", "mixed", "never", "parent",
  "self",
]);

export const PYTHON_RESERVED = new Set([
  "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue",
  "def", "del", "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in",
  "is", "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while", "with",
  "yield",
]);
