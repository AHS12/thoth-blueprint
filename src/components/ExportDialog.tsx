import { CodeGenerationPanel } from "@/components/codegen/CodeGenerationPanel";
import { FrameworkIcon } from "@/components/codegen/FrameworkIcon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CODEGEN_TARGETS } from "@/lib/codegen/registry";
import { type FlowInstance } from "thoth-flow";
import { flushSync } from "react-dom";
import { dbTypeDisplay as databaseTypeDisplay } from "@/lib/db-types";
import { getDialect, type ExportFormatId } from "@/lib/dialects";
import { exportToDbml, exportToJson, exportToSql } from "@/lib/exporter/sql-dbml-json-exporter";
import { exportToMermaid } from "@/lib/mermaid";
import { useUiStore } from "@/store/uiStore";
import { exportJsonSchemas, exportMongoose, exportMongosh } from "@/lib/document/exporters";
import { exportFirestoreIndexes, exportFirestoreRules, firestoreIndexCounts } from "@/lib/document/firestoreExporters";
import { exportPocketBaseMigration, exportPocketBaseSchemaJson, exportPocketBaseTypes, migrationTimestamp } from "@/lib/pocketbase/collections";
import { exportSupabaseMigration, exportSupabaseTypes, supabaseMigrationFileName } from "@/lib/supabase/supabaseExport";
import { type Diagram } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useStore } from "@/store/store";
import { showError, showSuccess } from "@/utils/toast";
import { saveAs } from "file-saver";
import { Check, Copy, Download, Loader2, Braces, ChevronRight, Database, FileCode2, FileJson, FileText, Image as ImageIcon, ShieldCheck, Terminal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { SelectableCard, SelectableCardGroup } from "./SelectableCard";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LANGUAGE_LABELS } from "@/lib/codegen/core/target";
import { useFormat } from "@/i18n/hooks";
import { i18n } from "@/i18n";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

type ExportFormat = ExportFormatId;

/** Platform names, shown as they are in every language. */
const PLATFORM = { mongodb: "MongoDB", firestore: "Firestore", pocketbase: "PocketBase", supabase: "Supabase" } as const;

/** File name suffix per export format. */
const EXPORT_EXTENSION: Record<ExportFormat, string> = {
  sql: "sql",
  dbml: "dbml",
  json: "json",
  svg: "svg",
  png: "png",
  mermaid: "mmd",
  mongosh: "mongosh.js",
  jsonschema: "schema.json",
  mongoose: "models.ts",
  firestoreIndexes: "firestore.indexes.json",
  firestoreRules: "firestore.rules",
  pbSchema: "pb_schema.json",
  pbMigration: "js",
  pbTypes: "pocketbase-types.ts",
  supabaseMigration: "sql",
  supabaseTypes: "database.types.ts",
};

/** The download's file name: most formats are `<diagram>.<extension>`; migrations use the platform's naming. */
function exportFileName(diagram: Diagram, format: ExportFormat): string {
  const base = diagram.name.replace(/\s+/g, "_");
  const slug = diagram.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "schema";
  if (format === "pbMigration") return `${migrationTimestamp()}_thoth_${slug}.js`;
  if (format === "supabaseMigration") return supabaseMigrationFileName(diagram);
  return `${base}.${EXPORT_EXTENSION[format]}`;
}
export type ExportDialogView = "formats" | "codegen";

interface ExportDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  diagram: Diagram | null | undefined;
  rfInstance: FlowInstance | null;
  /** Which view to show when the dialog opens (File → Generate Code opens "codegen"). */
  initialView?: ExportDialogView;
}

const PREVIEW_FRAMEWORKS = ["laravel", "doctrine", "drizzle", "mikroorm", "gorm", "laravel-rust"];
const DOCUMENT_PREVIEW_FRAMEWORKS = ["mongoose", "prisma-mongodb", "laravel-mongodb", "firestore-ts", "firestore-flutter", "firestore-kotlin"];

/** Previews longer than this are cut (the download is always complete). */
const PREVIEW_LIMIT = 60_000;

function buildTextExport(diagram: Diagram, format: ExportFormat, exportForeignKeyConstraint: boolean): string {
  switch (format) {
    case "sql":
      return exportToSql(diagram, { exportForeignKeyConstraint });
    case "dbml":
      return exportToDbml(diagram, { exportForeignKeyConstraint });
    case "json":
      return exportToJson(diagram);
    case "mermaid":
      return exportToMermaid(diagram);
    case "mongosh":
      return exportMongosh(diagram);
    case "jsonschema":
      return exportJsonSchemas(diagram);
    case "mongoose":
      return exportMongoose(diagram);
    case "firestoreIndexes":
      return exportFirestoreIndexes(diagram);
    case "firestoreRules":
      return exportFirestoreRules(diagram);
    case "pbSchema":
      return exportPocketBaseSchemaJson(diagram);
    case "pbMigration":
      return exportPocketBaseMigration(diagram);
    case "pbTypes":
      return exportPocketBaseTypes(diagram);
    case "supabaseMigration":
      return exportSupabaseMigration(diagram, { exportForeignKeyConstraint });
    case "supabaseTypes":
      return exportSupabaseTypes(diagram);
    default:
      throw new Error(i18n.t("io:export.notTextFormat", { format }));
  }
}

export function ExportDialog({
  isOpen,
  onOpenChange,
  diagram,
  rfInstance,
  initialView = "formats",
}: ExportDialogProps) {
  const { t } = useTranslation(["io", "common"]);
  const { formatList, formatNumber } = useFormat();
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat | null>(
    null
  );
  const [view, setView] = useState<ExportDialogView>(initialView);

  useEffect(() => {
    if (isOpen) setView(initialView);
  }, [isOpen, initialView]);

  const close = () => {
    onOpenChange(false);
    setSelectedFormat(null);
  };

  const [isExporting, setIsExporting] = useState(false);
  const [imageBackground, setImageBackground] = useState<"white" | "transparent" | "dark">("white");
  const [pngScale, setPngScale] = useState<1 | 2 | 3>(2);
  const [copied, setCopied] = useState(false);
  const exportForeignKeys = useStore((state) => state.settings.exportForeignKeyConstraint);
  const isImage = selectedFormat === "svg" || selectedFormat === "png";

  /** The text of a text format, or an error message to show instead of a preview. */
  const textExport = useMemo((): { text: string } | { error: string } | null => {
    if (!isOpen || !diagram || !selectedFormat || selectedFormat === "svg" || selectedFormat === "png") return null;
    try {
      return { text: buildTextExport(diagram, selectedFormat, exportForeignKeys) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }, [isOpen, diagram, selectedFormat, exportForeignKeys]);

  useEffect(() => setCopied(false), [selectedFormat]);

  const backgroundColor = imageBackground === "transparent" ? undefined : imageBackground === "dark" ? "#0b0f19" : "white";

  const handleCopy = async () => {
    if (!textExport || !("text" in textExport)) return;
    try {
      await navigator.clipboard.writeText(textExport.text);
      setCopied(true);
      showSuccess(t("export.toast.copied"));
    } catch {
      showError(t("export.toast.copyBlocked"));
    }
  };

  const handleExport = async () => {
    if (!diagram || !selectedFormat) return;
    setIsExporting(true);
    try {
      await useStore.getState().runCheckpointMigration();
      const base = diagram.name.replace(/\s+/g, "_");
      if (selectedFormat === "svg" || selectedFormat === "png") {
        if (!rfInstance || rfInstance.getNodes().length === 0) {
          showError(t("export.toast.empty"));
          return;
        }
        // Ink follows the theme, so white ink would vanish on a white image: match it to the background instead.
        const { setExportInk } = useUiStore.getState();
        flushSync(() => setExportInk(imageBackground === "transparent" ? null : imageBackground === "dark" ? "#fafafa" : "#18181b"));
        let image: string;
        try {
          const options = { padding: 40, ...(backgroundColor ? { backgroundColor } : {}) };
          image = selectedFormat === "svg" ? rfInstance.toSvg(options) : rfInstance.toPng({ ...options, scale: pngScale });
        } finally {
          setExportInk(null);
        }
        if (selectedFormat === "svg") {
          saveAs(new Blob([image], { type: "image/svg+xml;charset=utf-8" }), `${base}.svg`);
        } else {
          saveAs(await (await fetch(image)).blob(), `${base}.png`);
        }
      } else {
        if (!textExport || "error" in textExport) {
          if (textExport && "error" in textExport) toast.error(t("export.toast.failed"), { description: textExport.error });
          else showError(t("export.toast.nothing"));
          return;
        }
        saveAs(new Blob([textExport.text], { type: "text/plain;charset=utf-8" }), exportFileName(diagram, selectedFormat));
        if (selectedFormat === "firestoreIndexes") {
          const { singleField } = firestoreIndexCounts(diagram);
          if (singleField) showSuccess(t("export.toast.singleFieldIndexes", { count: singleField }));
        }
      }
      close();
    } catch (error) {
      // Keep the dialog open, so the choice can be changed and tried again.
      console.error("Export failed:", error);
      toast.error(t("export.toast.failed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      setIsExporting(false);
    }
  };

  const dbTypeDisplay = diagram ? databaseTypeDisplay[diagram.dbType] : "SQL";

  const shareOptions = [
    {
      id: "json",
      title: "JSON",
      icon: FileJson,
      description: t("export.formats.json"),
    },
    {
      id: "svg",
      title: "SVG",
      icon: ImageIcon,
      description: t("export.formats.svg"),
    },
    {
      id: "png",
      title: "PNG",
      icon: ImageIcon,
      description: t("export.formats.png"),
    },
  ];

  const queryOptions = [
    {
      id: "sql",
      title: dbTypeDisplay,
      icon: Database,
      description: t("export.formats.sql", { database: dbTypeDisplay }),
    },
    {
      id: "dbml",
      title: "DBML",
      icon: FileText,
      description: t("export.formats.dbml"),
    },
    {
      id: "mermaid",
      title: "Mermaid",
      icon: FileText,
      description: t("export.formats.mermaid"),
    },
  ];

  const mongoOptions = [
    {
      id: "mongosh",
      title: t("export.formats.mongoshTitle"),
      icon: Terminal,
      description: t("export.formats.mongosh"),
    },
    {
      id: "jsonschema",
      title: "$jsonSchema",
      icon: ShieldCheck,
      description: t("export.formats.jsonSchema"),
    },
    {
      id: "mongoose",
      title: t("export.formats.mongooseTitle"),
      icon: FileCode2,
      description: t("export.formats.mongoose"),
    },
  ];

  const firestoreOptions = [
    {
      id: "firestoreIndexes",
      title: "firestore.indexes.json",
      icon: Braces,
      description: t("export.formats.firestoreIndexes"),
    },
    {
      id: "firestoreRules",
      title: t("export.formats.firestoreRulesTitle"),
      icon: ShieldCheck,
      description: t("export.formats.firestoreRules"),
    },
  ];

  const pocketBaseOptions = [
    {
      id: "pbSchema",
      title: "pb_schema.json",
      icon: Braces,
      description: t("export.formats.pbSchema"),
    },
    {
      id: "pbMigration",
      title: t("export.formats.pbMigrationTitle"),
      icon: Terminal,
      description: t("export.formats.pbMigration"),
    },
    {
      id: "pbTypes",
      title: t("export.formats.pbTypesTitle"),
      icon: FileCode2,
      description: t("export.formats.pbTypes"),
    },
  ];

  const supabaseOptions = [
    {
      id: "supabaseMigration",
      title: t("export.formats.supabaseMigrationTitle"),
      icon: Database,
      description: t("export.formats.supabaseMigration"),
    },
    {
      id: "supabaseTypes",
      title: t("export.formats.supabaseTypesTitle"),
      icon: FileCode2,
      description: t("export.formats.supabaseTypes"),
    },
  ];

  const dialect = getDialect(diagram?.dbType);
  const isSupabase = diagram?.data.platform === "supabase";
  const visiblePocketBaseOptions = pocketBaseOptions.filter((opt) => dialect.exportFormats.includes(opt.id as ExportFormatId));
  const visibleFirestoreOptions = firestoreOptions.filter((opt) => dialect.exportFormats.includes(opt.id as ExportFormatId));
  const visibleShareOptions = shareOptions.filter((opt) => dialect.exportFormats.includes(opt.id as ExportFormatId));
  const visibleQueryOptions = queryOptions.filter((opt) => dialect.exportFormats.includes(opt.id as ExportFormatId));
  const visibleMongoOptions = mongoOptions.filter((opt) => dialect.exportFormats.includes(opt.id as ExportFormatId));

  const renderCards = (options: typeof shareOptions, label: string) => (
    <SelectableCardGroup label={label} className="grid grid-cols-3 gap-2 sm:gap-4">
      {options.map((opt, i) => (
        <SelectableCard
          key={opt.id}
          selected={selectedFormat === opt.id}
          tabbable={selectedFormat === opt.id || (i === 0 && !options.some((o) => o.id === selectedFormat))}
          onSelect={() => setSelectedFormat(opt.id as ExportFormat)}
        >
          {/* Compact on phones, so more formats fit above the preview. */}
          <CardHeader className="items-center p-3 sm:p-4">
            <opt.icon className="mb-1 h-6 w-6 sm:mb-2 sm:h-8 sm:w-8" />
            <CardTitle className="text-sm text-center sm:text-base">
              {opt.title}
            </CardTitle>
          </CardHeader>
          <CardContent className="hidden p-4 pt-0 text-center text-xs text-muted-foreground sm:block">
            {opt.description}
          </CardContent>
        </SelectableCard>
      ))}
    </SelectableCardGroup>
  );

  const codegenTargets = diagram ? CODEGEN_TARGETS.filter((t) => t.supportedDbTypes.includes(diagram.dbType)) : [];
  const codegenLanguages = [...new Set(codegenTargets.map((t) => LANGUAGE_LABELS[t.language]))];
  const codegenSummary = t("export.codegen.summary", {
    count: codegenTargets.length,
    languages: codegenLanguages.length > 0 ? formatList(codegenLanguages) : t("export.codegen.severalLanguages"),
  });

  const isCodegen = view === "codegen" && !!diagram && getDialect(diagram.dbType).frameworkCodegen;

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        onOpenChange(open);
        if (!open) setSelectedFormat(null);
      }}
    >
      {/* Fixed height for each view: picking a format or opening a preview doesn't resize the dialog. */}
      <DialogContent
        className={cn(
          "flex flex-col",
          isCodegen ? "h-[min(860px,calc(100dvh-2rem))] sm:max-w-6xl" : "h-[min(760px,calc(100dvh-2rem))] sm:max-w-3xl",
        )}
      >
        <DialogHeader>
          <DialogTitle>{isCodegen ? t("export.codegenTitle") : t("export.title")}</DialogTitle>
          <DialogDescription>
            {isCodegen
              ? dialect.document
                ? t("export.codegenDescriptionDocument")
                : t("export.codegenDescription")
              : t("export.description")}
          </DialogDescription>
        </DialogHeader>
        {isCodegen ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-1">
            <CodeGenerationPanel
              diagram={diagram}
              onBack={() => setView("formats")}
              onDone={close}
            />
          </div>
        ) : (
          <>
            {/* The format list takes the space left over by the options and preview below it. */}
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-1 py-2 sm:space-y-6 sm:px-4 sm:py-4">
              <div>
                <h3 className="text-base font-semibold mb-2 sm:text-lg sm:mb-4">{t("export.sections.share")}</h3>
                {renderCards(visibleShareOptions, t("export.sections.share"))}
              </div>

              <div>
                <h3 className="text-base font-semibold mb-2 sm:text-lg sm:mb-4">{t("export.sections.query")}</h3>
                {renderCards(visibleQueryOptions, t("export.sections.queryGroup"))}
              </div>

              {visibleMongoOptions.length > 0 && (
                <div>
                  <h3 className="text-base font-semibold mb-2 sm:text-lg sm:mb-4 flex items-center gap-2">
                    <Braces className="h-5 w-5" /> {PLATFORM.mongodb}
                  </h3>
                  {renderCards(visibleMongoOptions, t("export.sections.platformGroup", { platform: PLATFORM.mongodb }))}
                </div>
              )}

              {visibleFirestoreOptions.length > 0 && (
                <div>
                  <h3 className="text-base font-semibold mb-2 sm:text-lg sm:mb-4 flex items-center gap-2">
                    <Braces className="h-5 w-5" /> {PLATFORM.firestore}
                  </h3>
                  {renderCards(visibleFirestoreOptions, t("export.sections.platformGroup", { platform: PLATFORM.firestore }))}
                </div>
              )}

              {visiblePocketBaseOptions.length > 0 && (
                <div>
                  <h3 className="text-base font-semibold mb-2 sm:text-lg sm:mb-4 flex items-center gap-2">
                    <Braces className="h-5 w-5" /> {PLATFORM.pocketbase}
                  </h3>
                  {renderCards(visiblePocketBaseOptions, t("export.sections.platformGroup", { platform: PLATFORM.pocketbase }))}
                </div>
              )}

              {isSupabase && (
                <div>
                  <h3 className="text-base font-semibold mb-2 sm:text-lg sm:mb-4 flex items-center gap-2">
                    <Database className="h-5 w-5" /> {PLATFORM.supabase}
                  </h3>
                  {renderCards(supabaseOptions, t("export.sections.platformGroup", { platform: PLATFORM.supabase }))}
                </div>
              )}

              {dialect.frameworkCodegen && (
              <div>
                <h3 className="text-base font-semibold mb-2 sm:text-lg sm:mb-4">{t("export.sections.codegen")}</h3>
                <Card
                  role="button"
                  tabIndex={0}
                  onClick={() => setView("codegen")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setView("codegen");
                    }
                  }}
                  className="cursor-pointer transition-all hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <CardHeader className="flex-row items-center gap-4 space-y-0 p-4">
                    <div className="hidden sm:flex items-center gap-1.5">
                      {(dialect.document ? DOCUMENT_PREVIEW_FRAMEWORKS : PREVIEW_FRAMEWORKS).map((id) => (
                        <FrameworkIcon key={id} id={id} className="h-6 w-6" />
                      ))}
                    </div>
                    <div className="min-w-0 flex-1">
                      <CardTitle className="text-base">{dialect.document ? t("export.codegen.titleDocument") : t("export.codegen.title")}</CardTitle>
                      <p className="text-xs text-muted-foreground">
                        {codegenSummary}
                      </p>
                    </div>
                    <ChevronRight className="rtl:-scale-x-100 h-5 w-5 text-muted-foreground" />
                  </CardHeader>
                </Card>
              </div>
              )}
            </div>
            {selectedFormat && (
              <div className="shrink-0 space-y-3 border-t pt-3">
                {isImage ? (
                  <div className="flex flex-wrap items-end gap-4">
                    <div className="space-y-1">
                      <Label htmlFor="export-background" className="text-xs">{t("export.image.background")}</Label>
                      <Select value={imageBackground} onValueChange={(value) => setImageBackground(value as typeof imageBackground)}>
                        <SelectTrigger id="export-background" className="h-8 w-40"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="white">{t("export.image.white")}</SelectItem>
                          <SelectItem value="transparent">{t("export.image.transparent")}</SelectItem>
                          <SelectItem value="dark">{t("export.image.dark")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {selectedFormat === "png" && (
                      <div className="space-y-1">
                        <Label htmlFor="export-scale" className="text-xs">{t("export.image.resolution")}</Label>
                        <Select value={String(pngScale)} onValueChange={(value) => setPngScale(Number(value) as 1 | 2 | 3)}>
                          <SelectTrigger id="export-scale" className="h-8 w-40"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="1">{t("export.image.scale1")}</SelectItem>
                            <SelectItem value="2">{t("export.image.scale2")}</SelectItem>
                            <SelectItem value="3">{t("export.image.scale3")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {(selectedFormat === "sql" || selectedFormat === "dbml" || selectedFormat === "supabaseMigration") && (
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="export-fk"
                          checked={exportForeignKeys}
                          onCheckedChange={(checked) => useStore.getState().updateSettings({ exportForeignKeyConstraint: !!checked })}
                        />
                        <Label htmlFor="export-fk" className="text-sm">{t("export.includeForeignKeys")}</Label>
                      </div>
                    )}
                    {textExport && "error" in textExport ? (
                      <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                        {t("export.cannotProduce", { error: textExport.error })}
                      </p>
                    ) : textExport ? (
                      <div className="relative">
                        <pre
                          className="max-h-[26vh] overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs leading-relaxed"
                          aria-label={t("export.previewLabel")}
                          tabIndex={0}
                        >
                          {textExport.text.length > PREVIEW_LIMIT
                            ? `${textExport.text.slice(0, PREVIEW_LIMIT)}

${t("export.previewCut", { limit: formatNumber(PREVIEW_LIMIT) })}`
                            : textExport.text}
                        </pre>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            )}
            <div className="flex shrink-0 justify-end gap-2">
              {selectedFormat && !isImage && (
                <Button variant="outline" onClick={() => void handleCopy()} disabled={!textExport || "error" in textExport}>
                  {copied ? <Check className="me-2 h-4 w-4" /> : <Copy className="me-2 h-4 w-4" />}
                  {copied ? t("common:actions.copied") : t("common:actions.copy")}
                </Button>
              )}
              <Button onClick={() => void handleExport()} disabled={!selectedFormat || isExporting || (!!textExport && "error" in textExport)}>
                {isExporting ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Download className="me-2 h-4 w-4" />}
                {t("common:actions.download")}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
