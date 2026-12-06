import { GENERATED_BY } from "./run";
import { type CodegenContext, type CodegenTarget } from "./target";
import { type GeneratedFile } from "./types";

export interface ReadmeContent {
  /** Where to put the files and how to run them. */
  steps: string[];
  notes?: string[];
}

/** README.md placed at the root of every exported zip. */
export function readmeFile(target: CodegenTarget, ctx: CodegenContext, content: ReadmeContent): GeneratedFile {
  const parts = [
    `# ${ctx.schema.name}: ${target.title}${target.badge ? ` (${target.badge})` : ""}`,
    "",
    `${GENERATED_BY} on ${ctx.now.toISOString()} from a ${ctx.schema.dbType} diagram with ${ctx.schema.tables.length} table(s).`,
    "",
    `Documentation: ${target.docsUrl}`,
    "",
    "## Use these files",
    "",
    ...content.steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    "## Review before running",
    "",
    "Generated code is a starting point. Check types, defaults, indexes and foreign keys against your database before you run the migrations.",
  ];
  if (!ctx.options.foreignKeys) {
    parts.push("", "Foreign-key constraints were left out of the migrations (the export option was off).");
  }
  const notes = [...(content.notes ?? []), ...ctx.schema.warnings];
  if (notes.length > 0) {
    parts.push("", "## Notes", "", ...notes.map((n) => `- ${n}`));
  }
  return { path: "README.md", content: parts.join("\n") + "\n" };
}
