import { getDialect } from "@/lib/dialects";
import { FrameworkIcon } from "@/components/codegen/FrameworkIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { resolveOptions, type CodegenResult } from "@/lib/codegen/core/run";
import { startCodegen, type CodegenJob } from "@/lib/codegen/worker-client";
import { LANGUAGE_LABELS, type CodegenLanguage, type CodegenRunOptions, type CodegenTarget } from "@/lib/codegen/core/target";
import { CODEGEN_TARGETS, getCodegenTarget } from "@/lib/codegen/registry";
import { dbTypeDisplay } from "@/lib/db-types";
import { type Diagram } from "@/lib/types";
import { cn, downloadZip } from "@/lib/utils";
import { useStore } from "@/store/store";
import { showError, showSuccess } from "@/utils/toast";
import { AlertTriangle, ArrowLeft, Check, ChevronDown, ChevronRight, Copy, Download, ExternalLink, FileCode2, Folder, FolderOpen, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

const PREFS_KEY = "thoth.codegen.v1";

interface CodegenPrefs {
  targetId?: string | undefined;
  byTarget: Record<string, Partial<CodegenRunOptions>>;
}

function loadPrefs(): CodegenPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<CodegenPrefs>) : {};
    return { targetId: parsed.targetId, byTarget: parsed.byTarget ?? {} };
  } catch {
    return { byTarget: {} };
  }
}

function savePrefs(prefs: CodegenPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or quota: preferences are a convenience only
  }
}

/** Files listed per folder before "Show all": keeps the tree fast with thousands of tables. */
const FOLDER_PREVIEW_LIMIT = 200;

const LANGUAGE_ORDER: CodegenLanguage[] = ["php", "typescript", "python", "go", "rust", "dart", "kotlin", "swift"];

interface CodeGenerationPanelProps {
  diagram: Diagram;
  onBack: () => void;
  onDone: () => void;
}

const STAGE_KEYS = {
  "Exporting SQL": "stages.exportingSql",
  "Reading collections and references": "stages.readingCollections",
  "Reading tables and relationships": "stages.readingTables",
  "Writing documents": "stages.writingDocuments",
  "Writing entities": "stages.writingEntities",
  "Writing files": "stages.writingFiles",
  "Writing migrations": "stages.writingMigrations",
  "Writing models": "stages.writingModels",
} as const;

export function CodeGenerationPanel({ diagram, onBack, onDone }: CodeGenerationPanelProps) {
  const { t } = useTranslation(["codegen", "common"]);
  // Target text lives in the definitions, which the worker shares, so it is looked up here by target
  // id and option key (codegen.json "targets"), falling back to the definition's English.
  const lookup = t as unknown as (key: string, options: { defaultValue: string }) => string;
  const summaryOf = (item: CodegenTarget) => lookup(`targets.${item.id}.summary`, { defaultValue: item.summary });
  const optionText = (def: { key: string }, field: "label" | "description", english: string) =>
    lookup(`targets.${target.id}.options.${def.key}.${field}`, { defaultValue: english });
  const choiceLabel = (choice: { value: string; label: string }) => (choice.value === "preserve" ? t("choices.preserve") : choice.label);
  const badgeLabel = (badge: string) => (badge === "Beta" ? t("badge.beta") : badge);
  // The generators run in a worker without i18n; their few warnings have fixed English shapes.
  const warningLabel = (warning: string) => {
    let match = /^Skipped the many-to-many relationship between "(.+)" and "(.+)": model it with a junction table\.$/.exec(warning);
    if (match) return t("warnings.manyToMany", { source: match[1] ?? "", target: match[2] ?? "" });
    match = /^Skipped a relationship between "(.+)" and "(.+)": its columns could not be resolved\.$/.exec(warning);
    if (match) return t("warnings.unresolved", { source: match[1] ?? "", target: match[2] ?? "" });
    match = /^(.+) references a collection or field that no longer exists; it was generated as a plain field\.$/.exec(warning);
    if (match) return t("warnings.brokenReference", { field: match[1] ?? "" });
    return warning;
  };
  // The generators run in a worker without i18n and report fixed English stage names.
  const stageLabel = (stage: string) => {
    const key = STAGE_KEYS[stage as keyof typeof STAGE_KEYS];
    return key ? t(key) : stage;
  };
  const exportForeignKeys = useStore((s) => s.settings.exportForeignKeyConstraint);
  const [prefs, setPrefs] = useState<CodegenPrefs>(loadPrefs);
  const supports = (item: CodegenTarget) => item.supportedDbTypes.includes(diagram.dbType);
  const initial =
    [getCodegenTarget(prefs.targetId ?? ""), ...CODEGEN_TARGETS].find((item): item is CodegenTarget => !!item && supports(item)) ??
    CODEGEN_TARGETS[0];
  const [targetId, setTargetId] = useState<string>(initial?.id ?? "laravel");
  const target = getCodegenTarget(targetId) ?? CODEGEN_TARGETS[0]!;
  const options = useMemo(
    () => resolveOptions(target, prefs.byTarget[target.id], exportForeignKeys ?? true),
    [target, prefs, exportForeignKeys]
  );

  const [result, setResult] = useState<CodegenResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  // Folders showing every file; others show the first FOLDER_PREVIEW_LIMIT (huge diagrams)
  const [fullFolders, setFullFolders] = useState<Set<string>>(() => new Set());
  const [copied, setCopied] = useState(false);
  const tableCount = useMemo(() => diagram.data.nodes.filter((n) => !n.data.isDeleted).length, [diagram]);

  // `stage: null` until the generator reports its first stage (shown as "Starting").
  const [progress, setProgress] = useState<{ stage: string | null; done?: number | undefined; total?: number | undefined }>({
    stage: null,
  });
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [elapsed, setElapsed] = useState(0);

  // Generation runs in a Web Worker (see worker-client.ts): the dialog stays responsive and
  // the overlay shows live progress. A short debounce avoids a run per keystroke in options.
  useEffect(() => {
    setError(null);
    setIsGenerating(true);
    setProgress({ stage: null });
    setStartedAt(Date.now());
    setElapsed(0);
    let job: CodegenJob | null = null;
    let active = true;
    const handle = window.setTimeout(() => {
      job = startCodegen(target, diagram, options, (stage, done, total) => {
        if (active) setProgress({ stage, done, total });
      });
      job.promise
        .then((next) => {
          if (!active) return;
          setResult(next);
          setSelectedPath((current) =>
            current && next.files.some((f) => f.path === current)
              ? current
              : (next.files.find((f) => f.path !== "README.md") ?? next.files[0])?.path ?? null
          );
        })
        .catch((e: unknown) => {
          if (!active) return;
          setResult(null);
          setError(e instanceof Error ? e.message : String(e));
        })
        .finally(() => {
          if (active) setIsGenerating(false);
        });
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(handle);
      job?.cancel();
    };
  }, [target, diagram, options]);

  useEffect(() => {
    if (!isGenerating) return;
    const handle = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 500);
    return () => window.clearInterval(handle);
  }, [isGenerating, startedAt]);

  useEffect(() => {
    if (!copied) return;
    const handle = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(handle);
  }, [copied]);

  const visiblePaths = (dir: string, paths: string[]) => {
    if (paths.length <= FOLDER_PREVIEW_LIMIT || fullFolders.has(dir)) return paths;
    const head = paths.slice(0, FOLDER_PREVIEW_LIMIT);
    // Keep the open file visible even when it is past the limit
    return selectedPath && !head.includes(selectedPath) && paths.includes(selectedPath) ? [...head, selectedPath] : head;
  };

  const toggleFolder = (dir: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
  };

  const update = (patch: Partial<CodegenRunOptions>) => {
    setPrefs((prev) => {
      const current = prev.byTarget[target.id] ?? {};
      const next: CodegenPrefs = {
        targetId: target.id,
        byTarget: { ...prev.byTarget, [target.id]: { ...current, ...patch, extra: { ...(current.extra ?? {}), ...(patch.extra ?? {}) } } },
      };
      savePrefs(next);
      return next;
    });
  };

  const selectTarget = (id: string) => {
    setTargetId(id);
    setSelectedPath(null);
    setPrefs((prev) => {
      const next = { ...prev, targetId: id };
      savePrefs(next);
      return next;
    });
  };

  const selectedFile = result?.files.find((f) => f.path === selectedPath) ?? null;
  const folders = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const file of result?.files ?? []) {
      const slash = file.path.lastIndexOf("/");
      const dir = slash === -1 ? "" : file.path.slice(0, slash);
      const list = groups.get(dir);
      if (list) list.push(file.path);
      else groups.set(dir, [file.path]);
    }
    return [...groups.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  }, [result]);

  const nothingSelected = target.produces.models && target.produces.migrations && !options.models && !options.migrations;

  const handleCopy = async () => {
    if (!selectedFile) return;
    try {
      // Some embedded browsers leave the promise pending instead of rejecting
      await Promise.race([
        navigator.clipboard.writeText(selectedFile.content),
        new Promise((_, reject) => window.setTimeout(() => reject(new Error("timeout")), 1000)),
      ]);
      setCopied(true);
      return;
    } catch {
      // The Clipboard API is blocked in some contexts (insecure origins, embedded frames)
    }
    const textarea = document.createElement("textarea");
    textarea.value = selectedFile.content;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    // Inside the dialog, so its focus trap lets the textarea take the selection
    (document.activeElement?.closest('[role="dialog"]') ?? document.body).appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    if (ok) setCopied(true);
    else showError(t("toast.copyFailed"));
  };

  const handleDownload = async () => {
    if (!result) return;
    if (result.files.length === 0) {
      showError(getDialect(diagram.dbType).entityNoun === "collection" ? t("toast.noCollections") : t("toast.noTables"));
      return;
    }
    setIsDownloading(true);
    try {
      await useStore.getState().runCheckpointMigration();
      await downloadZip(
        result.files.map((f) => ({ filename: f.path, content: f.content })),
        `${diagram.name.replace(/\s+/g, "_")}_${target.id}.zip`
      );
      showSuccess(t("toast.downloaded", { framework: target.title }));
      onDone();
    } catch (e) {
      showError(t("toast.failed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack} className="-ms-2">
          <ArrowLeft className="rtl:-scale-x-100 h-4 w-4 me-1" />
          {t("back")}
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-[13rem_minmax(0,1fr)] min-h-0">
        {/* Framework list: a select on small screens, a grouped rail on wider ones */}
        <div className="md:hidden">
          <Select value={target.id} onValueChange={selectTarget}>
            <SelectTrigger aria-label={t("framework")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CODEGEN_TARGETS.map((item) => (
                <SelectItem key={item.id} value={item.id} disabled={!supports(item)}>
                  {item.title}
                  {item.badge ? ` (${badgeLabel(item.badge)})` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <nav aria-label={t("frameworks")} className="hidden md:flex flex-col gap-3 max-h-[60vh] overflow-y-auto pe-1">
          {LANGUAGE_ORDER.map((lang) => {
            const items = CODEGEN_TARGETS.filter((item) => item.language === lang);
            if (items.length === 0) return null;
            return (
              <div key={lang}>
                <div className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {LANGUAGE_LABELS[lang]}
                </div>
                <div className="flex flex-col gap-0.5">
                  {items.map((item) => {
                    const enabled = supports(item);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!enabled}
                        onClick={() => selectTarget(item.id)}
                        title={enabled ? summaryOf(item) : t("unsupported", { framework: item.title, database: dbTypeDisplay[diagram.dbType] })}
                        aria-current={item.id === target.id ? "true" : undefined}
                        className={cn(
                          "flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm transition-colors",
                          item.id === target.id ? "bg-accent text-accent-foreground font-medium" : "hover:bg-accent/60",
                          !enabled && "opacity-40 cursor-not-allowed hover:bg-transparent"
                        )}
                      >
                        <FrameworkIcon id={item.id} className="h-5 w-5" />
                        <span className="truncate" dir="auto">{item.title}</span>
                        {item.badge && (
                          <Badge variant="outline" className="ms-auto px-1 py-0 text-[0.6rem]">
                            {badgeLabel(item.badge)}
                          </Badge>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <section className="flex min-w-0 flex-col gap-4">
          <header className="flex items-start gap-3">
            <FrameworkIcon id={target.id} className="h-9 w-9" />
            <div className="min-w-0">
              <h3 className="flex items-center gap-2 text-lg font-semibold">
                {target.title}
                {target.badge && <Badge variant="secondary">{badgeLabel(target.badge)}</Badge>}
              </h3>
              <p className="text-sm text-muted-foreground">{summaryOf(target)}</p>
              <a
                href={target.docsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                {t("documentation")} <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </header>

          <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
            {target.produces.models && (
              <CheckOption
                id="cg-models"
                label={t("options.models")}
                checked={options.models}
                onChange={(v) => update({ models: v })}
              />
            )}
            {target.produces.migrations && (
              <CheckOption
                id="cg-migrations"
                label={target.kind === "document" ? t("options.setup") : t("options.migrations")}
                checked={options.migrations}
                onChange={(v) => update({ migrations: v })}
              />
            )}
            {target.kind !== "document" && (
              <CheckOption
                id="cg-fks"
                label={t("options.foreignKeys")}
                checked={options.foreignKeys}
                onChange={(v) => update({ foreignKeys: v })}
              />
            )}
            {target.options.map((def) => {
              const id = `cg-${target.id}-${def.key}`;
              const value = options.extra[def.key];
              if (def.type === "boolean") {
                return (
                  <CheckOption
                    key={def.key}
                    id={id}
                    label={optionText(def, "label", def.label)}
                    checked={value === true}
                    onChange={(v) => update({ extra: { [def.key]: v } })}
                  />
                );
              }
              return (
                <div key={def.key} className="flex flex-col gap-1">
                  <Label htmlFor={id} className="text-xs">
                    {optionText(def, "label", def.label)}
                  </Label>
                  {def.type === "select" ? (
                    <Select value={String(value)} onValueChange={(v) => update({ extra: { [def.key]: v } })}>
                      <SelectTrigger id={id} className="h-8">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {def.choices.map((c) => (
                          <SelectItem key={c.value} value={c.value}>
                            {choiceLabel(c)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id={id}
                      className="h-8"
                      value={String(value ?? "")}
                      placeholder={def.default}
                      onChange={(e) => update({ extra: { [def.key]: e.target.value } })}
                    />
                  )}
                  {def.description && <p className="text-[0.7rem] text-muted-foreground">{optionText(def, "description", def.description)}</p>}
                </div>
              );
            })}
          </div>

          {result && result.warnings.length > 0 && (
            <div className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <ul className="space-y-0.5">
                {result.warnings.map((w) => (
                  <li key={w}>{warningLabel(w)}</li>
                ))}
              </ul>
            </div>
          )}

          {error ? (
            <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {t("generateFailed", { framework: target.title, error })}
            </p>
          ) : nothingSelected ? (
            <p className="text-sm text-muted-foreground">{t("nothingSelected")}</p>
          ) : result && result.files.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {getDialect(diagram.dbType).entityNoun === "collection" ? t("emptyCollections") : t("emptyTables")}
            </p>
          ) : (
            <div className="relative grid min-h-0 gap-2 rounded-md border sm:grid-cols-[14rem_minmax(0,1fr)]">
              {isGenerating && (
                <div
                  role="status"
                  className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-md bg-background/80 text-sm text-muted-foreground backdrop-blur-[1px]"
                >
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  <span className="font-medium text-foreground">
                    {t("progress.generating", { framework: target.title, count: tableCount })}
                  </span>
                  <div className="h-1.5 w-56 overflow-hidden rounded-full bg-muted">
                    {progress.total ? (
                      <div
                        className="h-full rounded-full bg-primary transition-[width] duration-150"
                        style={{ width: `${Math.round(((progress.done ?? 0) / progress.total) * 100)}%` }}
                      />
                    ) : (
                      <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/70" />
                    )}
                  </div>
                  <span className="text-xs">
                    {progress.stage ? stageLabel(progress.stage) : t("progress.starting")}
                    {progress.total ? ` · ${progress.done ?? 0} / ${progress.total}` : ""}
                    {elapsed > 0 ? ` · ${t("progress.elapsed", { seconds: elapsed })}` : ""}
                  </span>
                </div>
              )}
              <div className="max-h-[38vh] min-h-[10rem] overflow-auto border-b p-2 text-xs sm:border-b-0 sm:border-e" role="tree" aria-label={t("files")} dir="ltr">
                {folders.length > 1 && (
                  <div className="mb-1 flex justify-end gap-2 px-1 text-[0.65rem] text-muted-foreground">
                    <button type="button" className="hover:text-foreground" onClick={() => setCollapsed(new Set())}>
                      {t("expandAll")}
                    </button>
                    <button
                      type="button"
                      className="hover:text-foreground"
                      onClick={() => setCollapsed(new Set(folders.map(([dir]) => dir).filter(Boolean)))}
                    >
                      {t("collapseAll")}
                    </button>
                  </div>
                )}
                {folders.map(([dir, paths]) => {
                  const isCollapsed = !!dir && collapsed.has(dir);
                  return (
                  <div key={dir || "root"} className="mb-1" role="group">
                    {dir && (
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleFolder(dir)}
                        className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-start text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                        title={dir}
                      >
                        {isCollapsed ? (
                          <ChevronRight className="rtl:-scale-x-100 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                        )}
                        {isCollapsed ? <Folder className="h-3.5 w-3.5 shrink-0" /> : <FolderOpen className="h-3.5 w-3.5 shrink-0" />}
                        <span className="truncate">{dir}/</span>
                        <span className="ms-auto ps-1 text-[0.65rem]">{paths.length}</span>
                      </button>
                    )}
                    {!isCollapsed && visiblePaths(dir, paths).map((p) => (
                      <button
                        key={p}
                        type="button"
                        role="treeitem"
                        aria-selected={p === selectedPath}
                        onClick={() => setSelectedPath(p)}
                        className={cn(
                          "flex w-full items-center gap-1 rounded px-1 py-0.5 text-start",
                          dir && "ps-6",
                          p === selectedPath ? "bg-accent font-medium" : "hover:bg-accent/60"
                        )}
                        title={p}
                      >
                        <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{p.slice(p.lastIndexOf("/") + 1)}</span>
                      </button>
                    ))}
                    {!isCollapsed && paths.length > FOLDER_PREVIEW_LIMIT && !fullFolders.has(dir) && (
                      <button
                        type="button"
                        onClick={() => setFullFolders((prev) => new Set(prev).add(dir))}
                        className={cn("w-full rounded px-1 py-0.5 text-start text-primary hover:underline", dir && "ps-6")}
                      >
                        {t("showAllFiles", { count: paths.length })}
                      </button>
                    )}
                  </div>
                  );
                })}
              </div>
              <div className="flex min-w-0 flex-col">
                <div className="flex items-center gap-2 border-b px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate font-mono text-[0.7rem] text-muted-foreground" title={selectedFile?.path}>
                    {selectedFile?.path ?? ""}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={handleCopy}
                    disabled={!selectedFile}
                    aria-label={t("copyFile")}
                  >
                    {copied ? <Check className="h-3.5 w-3.5 me-1" /> : <Copy className="h-3.5 w-3.5 me-1" />}
                    {copied ? t("common:actions.copied") : t("common:actions.copy")}
                  </Button>
                </div>
                <pre className="max-h-[38vh] min-h-[10rem] min-w-0 overflow-auto p-3 text-[0.7rem] leading-relaxed">
                  <code>{selectedFile?.content ?? ""}</code>
                </pre>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {result ? t("footerWithCount", { count: result.files.length }) : t("footer")}
            </p>
            <Button onClick={handleDownload} disabled={!result || result.files.length === 0 || !!error || isDownloading || isGenerating}>
              <Download className="h-4 w-4 me-2" />
              {t("downloadZip")}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}

function CheckOption({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      <Label htmlFor={id} className="text-sm font-normal">
        {label}
      </Label>
    </div>
  );
}
