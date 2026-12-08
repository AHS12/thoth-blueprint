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
import { dbTypeDisplay as databaseTypeDisplay } from "@/lib/db-types";
import { getDialect, type ExportFormatId } from "@/lib/dialects";
import { exportToDbml, exportToJson, exportToSql } from "@/lib/exporter/sql-dbml-json-exporter";
import { exportToMermaid } from "@/lib/mermaid";
import { exportJsonSchemas, exportMongoose, exportMongosh } from "@/lib/document/exporters";
import { exportFirestoreIndexes, exportFirestoreRules, firestoreIndexCounts } from "@/lib/document/firestoreExporters";
import { type Diagram } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useStore } from "@/store/store";
import { showError, showSuccess } from "@/utils/toast";
import { saveAs } from "file-saver";
import { Braces, ChevronRight, Database, FileCode2, FileJson, FileText, Image as ImageIcon, ShieldCheck, Terminal } from "lucide-react";
import { useEffect, useState } from "react";
import { SelectableCard, SelectableCardGroup } from "./SelectableCard";

type ExportFormat = ExportFormatId;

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
};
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

export function ExportDialog({
  isOpen,
  onOpenChange,
  diagram,
  rfInstance,
  initialView = "formats",
}: ExportDialogProps) {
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

  const handleExport = async () => {
    if (!diagram || !selectedFormat) return;

    const settings = useStore.getState().settings;
    await useStore.getState().runCheckpointMigration();

    const filename = `${diagram.name.replace(/\s+/g, "_")}.${EXPORT_EXTENSION[selectedFormat]}`;
    let data: string | Blob = "";

    try {
      switch (selectedFormat) {
        case "sql":
          data = exportToSql(diagram, { exportForeignKeyConstraint: settings.exportForeignKeyConstraint });
          break;
        case "dbml":
          data = exportToDbml(diagram, { exportForeignKeyConstraint: settings.exportForeignKeyConstraint });
          break;
        case "json":
          data = exportToJson(diagram);
          break;
        case "mermaid":
          data = exportToMermaid(diagram);
          break;
        case "mongosh":
          data = exportMongosh(diagram);
          break;
        case "jsonschema":
          data = exportJsonSchemas(diagram);
          break;
        case "mongoose":
          data = exportMongoose(diagram);
          break;
        case "firestoreIndexes": {
          data = exportFirestoreIndexes(diagram);
          const { singleField } = firestoreIndexCounts(diagram);
          if (singleField) {
            showSuccess(`${singleField} single-field index${singleField === 1 ? " was" : "es were"} left out: Firestore creates those automatically.`);
          }
          break;
        }
        case "firestoreRules":
          data = exportFirestoreRules(diagram);
          break;
        case "svg": {
          if (!rfInstance || rfInstance.getNodes().length === 0) {
            showError("Cannot export an empty diagram.");
            return;
          }
          const svg = rfInstance.toSvg({ padding: 40, backgroundColor: "white" });
          saveAs(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), `${diagram.name.replace(/\s+/g, "_")}.svg`);
          return;
        }
        case "png": {
          if (!rfInstance || rfInstance.getNodes().length === 0) {
            showError("Cannot export an empty diagram.");
            return;
          }
          const dataUrl = rfInstance.toPng({ padding: 40, backgroundColor: "white" });
          const blob = await (await fetch(dataUrl)).blob();
          saveAs(blob, `${diagram.name.replace(/\s+/g, "_")}.png`);
          return;
        }
      }
      const blob = new Blob([data], { type: "text/plain;charset=utf-8" });
      saveAs(blob, filename);
    } catch (error) {
      console.error("Export failed:", error);
      showError(
        `Export failed: ${error instanceof Error ? error.message : String(error)
        }`
      );
    } finally {
      close();
    }
  };

  const dbTypeDisplay = diagram ? databaseTypeDisplay[diagram.dbType] : "SQL";

  const shareOptions = [
    {
      id: "json",
      title: "JSON",
      icon: FileJson,
      description: "Export a JSON representation.",
    },
    {
      id: "svg",
      title: "SVG",
      icon: ImageIcon,
      description: "Export diagram as a .svg image.",
    },
    {
      id: "png",
      title: "PNG",
      icon: ImageIcon,
      description: "Export diagram as a .png image.",
    },
  ];

  const queryOptions = [
    {
      id: "sql",
      title: dbTypeDisplay,
      icon: Database,
      description: `Export schema as ${dbTypeDisplay} DDL.`,
    },
    {
      id: "dbml",
      title: "DBML",
      icon: FileText,
      description: "Export a DBML representation.",
    },
    {
      id: "mermaid",
      title: "Mermaid",
      icon: FileText,
      description: "Export as Mermaid syntax.",
    },
  ];

  const mongoOptions = [
    {
      id: "mongosh",
      title: "mongosh script",
      icon: Terminal,
      description: "Create collections with validators and indexes.",
    },
    {
      id: "jsonschema",
      title: "$jsonSchema",
      icon: ShieldCheck,
      description: "One validator per collection, as JSON.",
    },
    {
      id: "mongoose",
      title: "Mongoose models",
      icon: FileCode2,
      description: "TypeScript schemas and models with refs.",
    },
  ];

  const firestoreOptions = [
    {
      id: "firestoreIndexes",
      title: "firestore.indexes.json",
      icon: Braces,
      description: "Composite indexes for firebase deploy.",
    },
    {
      id: "firestoreRules",
      title: "Security rules (draft)",
      icon: ShieldCheck,
      description: "Field and type checks; denies all access until you add auth conditions.",
    },
  ];

  const dialect = getDialect(diagram?.dbType);
  const visibleFirestoreOptions = firestoreOptions.filter((opt) => dialect.exportFormats.includes(opt.id as ExportFormatId));
  const visibleShareOptions = shareOptions.filter((opt) => dialect.exportFormats.includes(opt.id as ExportFormatId));
  const visibleQueryOptions = queryOptions.filter((opt) => dialect.exportFormats.includes(opt.id as ExportFormatId));
  const visibleMongoOptions = mongoOptions.filter((opt) => dialect.exportFormats.includes(opt.id as ExportFormatId));

  const renderCards = (options: typeof shareOptions, label: string) => (
    <SelectableCardGroup label={label} className="grid grid-cols-2 sm:grid-cols-3 gap-4">
      {options.map((opt, i) => (
        <SelectableCard
          key={opt.id}
          selected={selectedFormat === opt.id}
          tabbable={selectedFormat === opt.id || (i === 0 && !options.some((o) => o.id === selectedFormat))}
          onSelect={() => setSelectedFormat(opt.id as ExportFormat)}
        >
          <CardHeader className="items-center p-4">
            <opt.icon className="h-8 w-8 mb-2" />
            <CardTitle className="text-base text-center">
              {opt.title}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-center text-xs text-muted-foreground p-4 pt-0">
            {opt.description}
          </CardContent>
        </SelectableCard>
      ))}
    </SelectableCardGroup>
  );

  const isCodegen = view === "codegen" && !!diagram && getDialect(diagram.dbType).frameworkCodegen;

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        onOpenChange(open);
        if (!open) setSelectedFormat(null);
      }}
    >
      <DialogContent className={cn(isCodegen ? "sm:max-w-6xl" : "sm:max-w-3xl")}>
        <DialogHeader>
          <DialogTitle>{isCodegen ? "Generate Code" : "Export Diagram"}</DialogTitle>
          <DialogDescription>
            {isCodegen
              ? dialect.document
                ? "Models and setup code for your framework, downloaded as a .zip."
                : "Models and migrations for your framework, downloaded as a .zip."
              : "Select a format to export your diagram."}
          </DialogDescription>
        </DialogHeader>
        {isCodegen ? (
          <div className="max-h-[80vh] overflow-y-auto px-1">
            <CodeGenerationPanel
              diagram={diagram}
              onBack={() => setView("formats")}
              onDone={close}
            />
          </div>
        ) : (
          <>
            <div className="py-4 space-y-6 max-h-[70vh] overflow-y-auto px-4">
              <div>
                <h3 className="text-lg font-semibold mb-4">Share</h3>
                {renderCards(visibleShareOptions, "Share")}
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-4">General / Query</h3>
                {renderCards(visibleQueryOptions, "General and query formats")}
              </div>

              {visibleMongoOptions.length > 0 && (
                <div>
                  <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                    <Braces className="h-5 w-5" /> MongoDB
                  </h3>
                  {renderCards(visibleMongoOptions, "MongoDB formats")}
                </div>
              )}

              {visibleFirestoreOptions.length > 0 && (
                <div>
                  <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                    <Braces className="h-5 w-5" /> Firestore
                  </h3>
                  {renderCards(visibleFirestoreOptions, "Firestore formats")}
                </div>
              )}

              {dialect.frameworkCodegen && (
              <div>
                <h3 className="text-lg font-semibold mb-4">Code Generation</h3>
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
                      {PREVIEW_FRAMEWORKS.map((id) => (
                        <FrameworkIcon key={id} id={id} className="h-6 w-6" />
                      ))}
                    </div>
                    <div className="min-w-0 flex-1">
                      <CardTitle className="text-base">Models & migrations</CardTitle>
                      <p className="text-xs text-muted-foreground">
                        {CODEGEN_TARGETS.length} frameworks across PHP, TypeScript, Python, Go and Rust, with a file preview.
                      </p>
                    </div>
                    <ChevronRight className="h-5 w-5 text-muted-foreground" />
                  </CardHeader>
                </Card>
              </div>
              )}
            </div>
            <div className="flex justify-end">
              <Button onClick={handleExport} disabled={!selectedFormat}>
                Export
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
