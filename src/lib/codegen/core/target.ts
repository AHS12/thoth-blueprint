import { type DatabaseType, type Diagram } from "@/lib/types";
import { type DocSchema } from "../document/schema";
import { type CgSchema, type GeneratedFile } from "./types";

export type CodegenLanguage = "php" | "typescript" | "python" | "go" | "rust" | "dart" | "kotlin" | "swift";

export const LANGUAGE_LABELS: Record<CodegenLanguage, string> = {
  php: "PHP",
  typescript: "TypeScript",
  python: "Python",
  go: "Go",
  rust: "Rust",
  dart: "Dart",
  kotlin: "Kotlin",
  swift: "Swift",
};

export type CodegenOptionValue = boolean | string;

export type CodegenOptionDef =
  | {
      key: string;
      label: string;
      description?: string | undefined;
      type: "boolean";
      default: boolean;
    }
  | {
      key: string;
      label: string;
      description?: string | undefined;
      type: "select";
      default: string;
      choices: Array<{ value: string; label: string }>;
    }
  | {
      key: string;
      label: string;
      description?: string | undefined;
      type: "text";
      default: string;
    };

export interface CodegenRunOptions {
  models: boolean;
  migrations: boolean;
  foreignKeys: boolean;
  /** Framework-specific options, keyed by `CodegenOptionDef.key`. */
  extra: Record<string, CodegenOptionValue>;
  /** Fixed time for file names and headers (makes output deterministic). */
  now?: Date | undefined;
}

/** Reports a generation stage, with a count when the stage goes table by table. */
export type CodegenProgress = (stage: string, done?: number, total?: number) => void;

export interface CodegenContext {
  diagram: Diagram;
  schema: CgSchema;
  options: CodegenRunOptions;
  now: Date;
  progress?: CodegenProgress | undefined;
  /** Document databases (MongoDB, Firestore): the schema document targets read. Unset for SQL targets. */
  docSchema?: DocSchema | undefined;
}

/** `ctx.docSchema` for a document target; throws if a SQL run reached one by mistake. */
export function requireDocSchema(ctx: CodegenContext): DocSchema {
  if (!ctx.docSchema) throw new Error("This generator needs a MongoDB or Firestore diagram.");
  return ctx.docSchema;
}

export interface CodegenTarget {
  id: string;
  title: string;
  language: CodegenLanguage;
  /** One line shown in the framework list. */
  summary: string;
  badge?: "Beta" | undefined;
  /** Link to the framework's documentation. */
  docsUrl: string;
  supportedDbTypes: DatabaseType[];
  /**
   * "document" targets read `ctx.docSchema`; their "migrations" are setup files
   * (indexes, validators), and they have no foreign keys.
   */
  kind?: "sql" | "document" | undefined;
  /** What the target can produce; the dialog only shows toggles for true values. */
  produces: { models: boolean; migrations: boolean };
  options: CodegenOptionDef[];
  generate(ctx: CodegenContext): GeneratedFile[];
}

export function optionBool(ctx: CodegenContext, key: string, fallback: boolean): boolean {
  const value = ctx.options.extra[key];
  return typeof value === "boolean" ? value : fallback;
}

export function optionString(ctx: CodegenContext, key: string, fallback: string): string {
  const value = ctx.options.extra[key];
  return typeof value === "string" ? value : fallback;
}

/** Shared option: keep table names as drawn, or normalize them to snake_case. */
export function tableNamingOption(defaultValue: "preserve" | "snake"): CodegenOptionDef {
  return {
    key: "tableNaming",
    label: "Table names",
    type: "select",
    default: defaultValue,
    choices: [
      { value: "preserve", label: "As in the diagram" },
      { value: "snake", label: "snake_case" },
    ],
  };
}
