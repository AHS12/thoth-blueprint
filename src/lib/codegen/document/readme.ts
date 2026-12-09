import { GENERATED_BY } from "../core/run";
import { type CodegenContext, type CodegenTarget, requireDocSchema } from "../core/target";
import { type GeneratedFile } from "../core/types";

export interface DocReadmeContent {
  /** Install commands, where to put the files, how to use them. */
  steps: string[];
  notes?: string[];
}

/** README.md at the root of every document-target zip. */
export function docReadmeFile(target: CodegenTarget, ctx: CodegenContext, content: DocReadmeContent): GeneratedFile {
  const schema = requireDocSchema(ctx);
  const db = schema.dialect === "firestore" ? "Cloud Firestore" : "MongoDB";
  const parts = [
    `# ${schema.name}: ${target.title}${target.badge ? ` (${target.badge})` : ""}`,
    "",
    `${GENERATED_BY} on ${ctx.now.toISOString()} from a ${db} diagram with ${schema.collections.length} collection(s).`,
    "",
    `Documentation: ${target.docsUrl}`,
    "",
    "## Use these files",
    "",
    ...content.steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    "## Review before using",
    "",
    `${db} doesn't enforce the shape drawn in the diagram: these files describe it. Check types, required fields, defaults, references and indexes before relying on them.`,
  ];
  const notes = [...(content.notes ?? []), ...schema.warnings];
  if (notes.length > 0) parts.push("", "## Notes", "", ...notes.map((n) => `- ${n}`));
  return { path: "README.md", content: parts.join("\n") + "\n" };
}
