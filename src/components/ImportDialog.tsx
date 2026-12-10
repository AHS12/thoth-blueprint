import { DATABASE_CHOICE_KEYS, DATABASE_CHOICES, databaseChoice, type DatabaseChoiceKey } from "@/components/databaseChoices";
import { DatabaseTypeIcon } from "@/components/icons/DatabaseTypeIcon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { importFromJson } from "@/lib/importer";
import { parseMySqlDdlAsync } from "@/lib/importer/mysql-ddl-parser";
import { dbTypeDisplay } from "@/lib/db-types";
import { getDialect } from "@/lib/dialects";
import { type DatabaseType, type Diagram } from "@/lib/types";
import { parsePocketBaseCollections, pocketBaseToDiagramData } from "@/lib/pocketbase/collections";
import { cn } from "@/lib/utils";
import { useStore } from "@/store/store";
import { showError, showSuccess } from "@/utils/toast";
import { collectionsFromDocuments, collectionsFromJsonSchema, collectionsToDiagramData } from "@/lib/document/inferSchema";
import { firestoreCollectionsFromDocuments, firestoreCollectionsFromIndexes, firestoreCollectionsToDiagramData } from "@/lib/document/firestoreImport";
import { zodResolver } from "@hookform/resolvers/zod";
import { Braces, Database, FileJson, FileText, ShieldCheck, Terminal, Upload } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { SelectableCard, SelectableCardGroup } from "./SelectableCard";
import { useDropzone } from "react-dropzone";
import { useForm } from "react-hook-form";
import * as z from "zod";

const formSchema = z.object({
  name: z.string().trim().min(1, "Diagram name is required"),
  /** A database card: a dialect, or Supabase (PostgreSQL with the Supabase profile). */
  dbType: z.enum(DATABASE_CHOICE_KEYS),
  importType: z.enum(["json", "sql", "dbml", "documents", "jsonschema", "firestoreIndexes", "pbSchema"]),
  content: z.string().min(1, "Content to import is required"),
  reorganizeAfterImport: z.boolean().optional(),
});

interface ImportDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onImportDiagram: (diagramData: { name: string; dbType: DatabaseType; data: Diagram['data'] }) => void;
}

export function ImportDialog({ isOpen, onOpenChange, onImportDiagram }: ImportDialogProps) {
  const [activeTab, setActiveTab] = useState("json");
  const [isParsing, setIsParsing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [uiStep, setUiStep] = useState<1 | 2>(1);
  /** MongoDB: name for a collection imported from a plain array of documents. */
  const [collectionName, setCollectionName] = useState("");
  const [importError, setImportError] = useState<{ message: string; line?: number | undefined } | null>(null);
  const contentRef = useRef<HTMLTextAreaElement | null>(null);
  /** Selects a line of the pasted content, for "Go to line". */
  const goToLine = (line: number) => {
    const area = contentRef.current;
    if (!area) return;
    const lines = area.value.split(/\r?\n/);
    const start = lines.slice(0, Math.max(0, line - 1)).reduce((sum, l) => sum + l.length + 1, 0);
    const end = start + (lines[line - 1]?.length ?? 0);
    area.focus();
    area.setSelectionRange(start, end);
    // Scroll the line into view: roughly line height times line number.
    area.scrollTop = Math.max(0, (line - 3) * 18);
  };
  /** The name was filled in for the user; a file name may replace it. */
  const autoNamedRef = useRef(false);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    mode: "onChange",
    reValidateMode: "onChange",
    defaultValues: {
      name: "",
      dbType: "mysql",
      importType: "json",
      content: "",
      reorganizeAfterImport: true,
    },
  });

  const content = form.watch("content");
  const nameValue = form.watch("name");
  const selectedChoice = databaseChoice(form.watch("dbType"));
  const selectedDbType = selectedChoice.dbType;
  const isSupabase = selectedChoice.platform === "supabase";
  const supportsDdlImport = getDialect(selectedDbType).ddlImport;
  const supportsDocumentImport = getDialect(selectedDbType).documentImport;
  const documentSources = getDialect(selectedDbType).documentImportSources ?? [];
  const isFirestore = selectedDbType === "firestore";
  const contentLabel =
    activeTab === "json" ? "JSON Content"
      : activeTab === "dbml" ? "DBML Content"
        : activeTab === "documents" ? "Documents"
          : activeTab === "jsonschema" ? "$jsonSchema"
            : activeTab === "firestoreIndexes" ? "firestore.indexes.json"
              : activeTab === "pbSchema" ? "pb_schema.json"
                : "SQL Content";
  const acceptedExtensions = useMemo(() =>
    activeTab === "dbml" ? [".dbml"]
      : activeTab === "sql" ? [".sql"]
        : activeTab === "documents" ? [".json", ".ndjson", ".jsonl"]
          : [".json"], [activeTab]);

  const handleFileRead = useCallback((file: File) => {
    if (!acceptedExtensions.some((ext) => file.name.toLowerCase().endsWith(ext))) {
      showError(`Invalid file type. Please upload a ${acceptedExtensions.join(" / ")} file.`);
      return;
    }
    if (autoNamedRef.current || !form.getValues("name").trim()) {
      form.setValue("name", file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || file.name);
      autoNamedRef.current = true;
    }
    // A collection exported as users.json is most likely called "users".
    if (activeTab === "documents" && !collectionName) setCollectionName(file.name.replace(/\.[^.]+$/, ""));

    const reader = new FileReader();
    reader.onload = (e) => {
      const fileContent = e.target?.result as string;
      form.setValue("content", fileContent);
    };
    reader.readAsText(file);
  }, [activeTab, acceptedExtensions, collectionName, form]);

  const onDrop = useCallback((acceptedFiles: File[]) => {
    const file = acceptedFiles[0];
    if (file) {
      handleFileRead(file);
    }
  }, [handleFileRead]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: activeTab === 'json' || activeTab === 'jsonschema' || activeTab === 'firestoreIndexes' || activeTab === 'pbSchema'
      ? { 'application/json': ['.json'] }
      : activeTab === 'documents'
        ? { 'application/json': ['.json'], 'application/x-ndjson': ['.ndjson', '.jsonl'] }
        : activeTab === 'dbml'
          ? { 'text/plain': ['.dbml'] }
          : { 'application/sql': ['.sql'] },
    multiple: false,
  });

  const handleTabChange = (value: string) => {
    setActiveTab(value);
    form.setValue("importType", value as z.infer<typeof formSchema>["importType"]);
    form.setValue("content", ""); // Clear content on tab switch
    form.clearErrors("content");
  };


  const selectDatabase = (key: DatabaseChoiceKey) => {
    const choice = databaseChoice(key);
    // The name can come later: until it's typed, it follows the uploaded file's name.
    if (!form.getValues("name").trim()) {
      form.setValue("name", `Imported ${choice.label} schema`);
      autoNamedRef.current = true;
    }
    form.clearErrors("name");
    form.setValue("dbType", key);
    // Start on the source people have for this platform.
    const tab = choice.dbType === "pocketbase" ? "pbSchema" : choice.platform === "supabase" ? "sql" : "json";
    setActiveTab(tab);
    form.setValue("importType", tab);
    setUiStep(2);
  };

  async function onSubmit(values: z.infer<typeof formSchema>) {
    try {
      // Import path enforces checkpoint compatibility migration by default.
      await useStore.getState().runCheckpointMigration();

      let diagramData: Diagram['data'];
      const choice = databaseChoice(values.dbType);
      const dbType: DatabaseType = choice.dbType;
      const isDocumentSource = values.importType === "documents" || values.importType === "jsonschema" || values.importType === "firestoreIndexes" || values.importType === "pbSchema";
      if (isDocumentSource ? !getDialect(dbType).documentImport : values.importType !== "json" && !getDialect(dbType).ddlImport) {
        showError(`That import source isn't available for ${dbTypeDisplay[dbType]} diagrams.`);
        return;
      }

      if (values.importType === "json") {
        diagramData = importFromJson(values.content);
      } else if (values.importType === "pbSchema") {
        const { collections, legacy } = parsePocketBaseCollections(values.content);
        const result = pocketBaseToDiagramData(collections);
        diagramData = result.data;
        showSuccess(
          `Imported ${collections.length} collection${collections.length === 1 ? "" : "s"}` +
          (result.relations ? ` with ${result.relations} relation${result.relations === 1 ? "" : "s"}` : "") +
          (legacy ? ", converted from the pre-0.23 format." : "."),
        );
      } else if (values.importType === "sql" && choice.platform === "supabase") {
        setIsParsing(true);
        setProgress(0);
        setProgressLabel("Reading the Supabase schema...");
        const { parseSupabaseSql } = await import("../lib/supabase/supabaseImport");
        const result = await parseSupabaseSql(values.content, (p, label) => {
          setProgress(p);
          if (label) setProgressLabel(label);
        }, values.reorganizeAfterImport);
        diagramData = result.data;
        const { tables, policies, rlsTables, kept } = result.stats;
        showSuccess(
          `Imported ${tables} table${tables === 1 ? "" : "s"}` +
          (rlsTables ? `, row level security on ${rlsTables}` : "") +
          (policies ? `, ${policies} polic${policies === 1 ? "y" : "ies"}` : "") +
          (kept ? `; ${kept} other statement${kept === 1 ? " is" : "s are"} kept for export.` : "."),
        );
        setIsParsing(false);
      } else if (isDocumentSource && dbType === "firestore") {
        const fallbackName = collectionName.trim() || "collection";
        const collections = values.importType === "firestoreIndexes"
          ? firestoreCollectionsFromIndexes(values.content)
          : firestoreCollectionsFromDocuments(values.content, fallbackName);
        const result = firestoreCollectionsToDiagramData(collections);
        diagramData = result.data;
        const subcollections = collections.filter((c) => c.parentKey).length;
        showSuccess(
          `Imported ${collections.length} collection${collections.length === 1 ? "" : "s"}` +
          (subcollections ? ` (${subcollections} subcollection${subcollections === 1 ? "" : "s"})` : "") +
          (result.linked ? `, linked ${result.linked} reference${result.linked === 1 ? "" : "s"}.` : "."),
        );
      } else if (isDocumentSource) {
        const fallbackName = collectionName.trim() || "collection";
        const collections = values.importType === "documents"
          ? collectionsFromDocuments(values.content, fallbackName)
          : collectionsFromJsonSchema(values.content, fallbackName);
        const result = collectionsToDiagramData(collections);
        diagramData = result.data;
        showSuccess(
          `Imported ${collections.length} collection${collections.length === 1 ? "" : "s"}` +
          (result.linked ? `, linked ${result.linked} reference${result.linked === 1 ? "" : "s"} by name.` : "."),
        );
      } else if (values.importType === "sql") {
        setIsParsing(true);
        setProgress(0);
        setProgressLabel("Starting import...");

        if (dbType === 'mysql') {
          diagramData = await parseMySqlDdlAsync(values.content, (p, label) => {
            setProgress(p);
            if (label) setProgressLabel(label);
          }, values.reorganizeAfterImport);
        } else if (dbType === 'postgres') {
          // Import PostgreSQL DDL
          const { parsePostgreSqlDdlAsync } = await import('../lib/importer/postgres-ddl-parser');
          diagramData = await parsePostgreSqlDdlAsync(values.content, (p, label) => {
            setProgress(p);
            if (label) setProgressLabel(label);
          }, values.reorganizeAfterImport);
        } else if (dbType === "sqlite") {
          const { parseSqliteDdlAsync } = await import("../lib/importer/sqlite-ddl-parser");
          diagramData = await parseSqliteDdlAsync(values.content, (p, label) => {
            setProgress(p);
            if (label) setProgressLabel(label);
          }, values.reorganizeAfterImport);
        } else if (dbType === "mssql") {
          const { parseMsSqlDdlAsync } = await import("../lib/importer/mssql-ddl-parser");
          diagramData = await parseMsSqlDdlAsync(values.content, (p, label) => {
            setProgress(p);
            if (label) setProgressLabel(label);
          }, values.reorganizeAfterImport);
        } else {
          showError(`Sorry, ${dbType} DDL import is not supported at the moment.`);
          setIsParsing(false);
          return;
        }
        setIsParsing(false);
      } else if (values.importType === "dbml") {
        setIsParsing(true);
        setProgress(0);
        setProgressLabel("Starting DBML import...");

        const { parseDbmlAsync } = await import("@/lib/importer/dbml-parser");
        diagramData = await parseDbmlAsync(values.content, (p, label) => {
          setProgress(p);
          if (label) setProgressLabel(label);
        }, values.reorganizeAfterImport);

        setIsParsing(false);
      } else {
        throw new Error("Invalid import type");
      }

      if (choice.platform && !diagramData.platform) diagramData = { ...diagramData, platform: choice.platform };
      onImportDiagram({ name: values.name, dbType, data: diagramData });
      onOpenChange(false);
      form.reset();
      setActiveTab("json");
      setProgress(0);
      setProgressLabel("");
      setIsParsing(false);
    } catch (error) {
      console.error("Import failed:", error);
      const message = error instanceof Error ? error.message : "An unknown error occurred during import.";
      // Shown next to the content, with a jump to the line when the parser names one.
      const lineMatch = /line[:\s]+(\d+)/i.exec(message) ?? /\((\d+):(\d+)\)/.exec(message);
      setImportError({ message, line: lineMatch?.[1] ? Number(lineMatch[1]) : undefined });
      showError("Import failed: see the details under the content.");
      setIsParsing(false);
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent
        className="
          w-[calc(100vw-2rem)] sm:w-full
          sm:max-w-2xl md:max-w-3xl lg:max-w-4xl xl:max-w-5xl
          flex h-[min(780px,calc(100dvh-2rem))] flex-col
        "
      >
        <DialogHeader>
          <DialogTitle>Import Diagram</DialogTitle>
          <DialogDescription>
            Import a diagram from JSON, SQL schema, or DBML file.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
            {/* Scrollable content area to keep dialog height-aware */}
            <div className="min-h-0 flex-1 overflow-y-auto px-1 space-y-4">
              {uiStep === 1 && (
                <div className="space-y-3 px-0 sm:px-4 md:px-6 pb-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium">Step 1 — Diagram details</h3>
                    <span className="text-xs text-muted-foreground">Name and database</span>
                  </div>
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Diagram Name</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="e.g., My Imported Schema"
                            {...field}
                            onChange={(e) => {
                              autoNamedRef.current = false;
                              field.onChange(e);
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="space-y-2">
                    <FormLabel>Database</FormLabel>
                    <SelectableCardGroup label="Database" className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-3">
                      {DATABASE_CHOICES.map((db, i) => {
                        const selected = form.getValues("dbType") === db.key;
                        return (
                          <SelectableCard
                            key={db.key}
                            selected={selected}
                            tabbable={selected || i === 0}
                            onSelect={() => selectDatabase(db.key)}
                          >
                            <CardHeader className="flex items-center gap-3 py-3">
                              {db.icon}
                              <div>
                                <CardTitle className="text-base">{db.label}</CardTitle>
                                <CardDescription className="text-xs">{db.description}</CardDescription>
                              </div>
                            </CardHeader>
                          </SelectableCard>
                        );
                      })}
                    </SelectableCardGroup>
                  </div>
                </div>
              )}

              {uiStep === 2 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium">Step 2 — Import source</h3>
                    <span className="text-xs text-muted-foreground">{supportsDdlImport ? "JSON, SQL DDL, or DBML" : "JSON"}</span>
                  </div>
                  {/* Summary of selections from Step 1 */}
                  <div className="flex items-center justify-between rounded-md border p-3 bg-muted/30">
                    <div className="flex items-center gap-3">
                      <DatabaseTypeIcon dbType={selectedDbType} platform={selectedChoice.platform} className="h-5" />
                      <div className="text-sm">
                        <div className="font-medium">{form.getValues("name") || "Untitled diagram"}</div>
                        <div className="text-muted-foreground">
                          Database: {isSupabase ? "Supabase (PostgreSQL)" : dbTypeDisplay[selectedDbType]}
                        </div>
                      </div>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => setUiStep(1)}>
                      Change
                    </Button>
                  </div>
                  <SelectableCardGroup label="Import source" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <SelectableCard
                      selected={activeTab === "json"}
                      onSelect={() => handleTabChange("json")}
                    >
                      <CardHeader className="flex items-center gap-3 py-3">
                        <FileJson className="h-5 w-5" />
                        <div>
                          <CardTitle className="text-base">From JSON</CardTitle>
                          <CardDescription className="text-xs">Exported app JSON</CardDescription>
                        </div>
                      </CardHeader>
                    </SelectableCard>
                    {documentSources.includes("pbSchema") && (
                    <SelectableCard
                      selected={activeTab === "pbSchema"}
                      onSelect={() => handleTabChange("pbSchema")}
                    >
                      <CardHeader className="flex items-center gap-3 py-3">
                        <Braces className="h-5 w-5" />
                        <div>
                          <CardTitle className="text-base">From collections</CardTitle>
                          <CardDescription className="text-xs">pb_schema.json</CardDescription>
                        </div>
                      </CardHeader>
                    </SelectableCard>
                    )}
                    {supportsDocumentImport && documentSources.includes("documents") && (
                    <>
                    <SelectableCard
                      selected={activeTab === "documents"}
                      onSelect={() => handleTabChange("documents")}
                    >
                      <CardHeader className="flex items-center gap-3 py-3">
                        <Braces className="h-5 w-5" />
                        <div>
                          <CardTitle className="text-base">From documents</CardTitle>
                          <CardDescription className="text-xs">{isFirestore ? "Exported documents (JSON)" : "Sample JSON / mongoexport"}</CardDescription>
                        </div>
                      </CardHeader>
                    </SelectableCard>
                    {documentSources.includes("firestoreIndexes") && (
                    <SelectableCard
                      selected={activeTab === "firestoreIndexes"}
                      onSelect={() => handleTabChange("firestoreIndexes")}
                    >
                      <CardHeader className="flex items-center gap-3 py-3">
                        <ShieldCheck className="h-5 w-5" />
                        <div>
                          <CardTitle className="text-base">From indexes</CardTitle>
                          <CardDescription className="text-xs">firestore.indexes.json</CardDescription>
                        </div>
                      </CardHeader>
                    </SelectableCard>
                    )}
                    {documentSources.includes("jsonschema") && (
                    <SelectableCard
                      selected={activeTab === "jsonschema"}
                      onSelect={() => handleTabChange("jsonschema")}
                    >
                      <CardHeader className="flex items-center gap-3 py-3">
                        <ShieldCheck className="h-5 w-5" />
                        <div>
                          <CardTitle className="text-base">From $jsonSchema</CardTitle>
                          <CardDescription className="text-xs">Collection validators</CardDescription>
                        </div>
                      </CardHeader>
                    </SelectableCard>
                    )}
                    </>
                    )}
                    {supportsDdlImport && (
                    <>
                    <SelectableCard
                      selected={activeTab === "sql"}
                      onSelect={() => handleTabChange("sql")}
                    >
                      <CardHeader className="flex items-center gap-3 py-3">
                        <FileText className="h-5 w-5" />
                        <div>
                          <CardTitle className="text-base">From SQL (DDL)</CardTitle>
                          <CardDescription className="text-xs">{isSupabase ? "db dump or migrations" : `${dbTypeDisplay[selectedDbType]} CREATE TABLE`}</CardDescription>
                        </div>
                      </CardHeader>
                    </SelectableCard>
                    <SelectableCard
                      selected={activeTab === "dbml"}
                      onSelect={() => handleTabChange("dbml")}
                    >
                      <CardHeader className="flex items-center gap-3 py-3">
                        <Database className="h-5 w-5" />
                        <div>
                          <CardTitle className="text-base">From DBML</CardTitle>
                          <CardDescription className="text-xs">Database Markup Language</CardDescription>
                        </div>
                      </CardHeader>
                    </SelectableCard>
                    </>
                    )}
                  </SelectableCardGroup>
                </div>
              )}

              {uiStep === 2 && (
                <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
                  <TabsContent value="json" className="mt-4">
                    <p className="text-sm text-muted-foreground mb-2">
                      Import a diagram from a JSON file previously exported from this application.
                    </p>
                  </TabsContent>
                  <TabsContent value="documents" className="mt-4 space-y-3">
                    <p className="text-sm text-muted-foreground">
                      Paste or upload sample documents. The schema is worked out here in your browser: field types,
                      nested objects and arrays, and which fields are optional. Fields like <code>userId</code> are linked
                      to a matching collection.
                    </p>
                    {isFirestore ? (
                    <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-1">
                      <li><code>{'{ "users": { "<docId>": { … } } }'}</code> or <code>{'{ "users": [ … ] }'}</code>, one key per collection</li>
                      <li>Subcollections nested under <code>__collections__</code>, as common export tools write them</li>
                      <li>Admin SDK values (<code>_seconds</code>, <code>_latitude</code>, <code>_path</code>) and tagged values (<code>__datatype__</code>) keep their Firestore type</li>
                    </ul>
                    ) : (
                    <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-1">
                      <li>A JSON array of documents, or <code>mongoexport</code> output (one document per line)</li>
                      <li><code>{'{ "users": [ … ], "orders": [ … ] }'}</code> for several collections at once</li>
                      <li>Extended JSON such as <code>{'{"$oid": …}'}</code> and <code>{'{"$date": …}'}</code> keeps its BSON type</li>
                    </ul>
                    )}
                    <div className="flex items-center gap-2">
                      <label htmlFor="import-collection-name" className="text-sm shrink-0">Collection name</label>
                      <Input
                        id="import-collection-name"
                        value={collectionName}
                        onChange={(e) => setCollectionName(e.target.value)}
                        placeholder="users"
                        className="h-8"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">Used when the input is a single list of documents.</p>
                  </TabsContent>
                  <TabsContent value="pbSchema" className="mt-4 space-y-3">
                    <p className="text-sm text-muted-foreground">
                      Paste or upload the collections JSON from the PocketBase dashboard: Settings &rarr; Export collections
                      (or the <code>items</code> of <code>GET /api/collections</code>). Relation fields are linked to their
                      collections, and API rules, collection types and indexes are kept.
                    </p>
                    <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-1">
                      <li>PocketBase v0.23 and later; older exports (<code>schema</code> with field <code>options</code>) are converted</li>
                      <li>Collection and field ids are kept, so exporting back updates the same collections</li>
                      <li>Settings the diagram doesn&apos;t show (auth options, email templates, field limits) are kept and written back</li>
                    </ul>
                  </TabsContent>
                  <TabsContent value="firestoreIndexes" className="mt-4 space-y-3">
                    <p className="text-sm text-muted-foreground">
                      Paste or upload <code>firestore.indexes.json</code> (from <code>firebase firestore:indexes</code>).
                      Each <code>collectionGroup</code> becomes a collection with the indexed fields and its composite
                      indexes, including query scope, order and array-contains.
                    </p>
                  </TabsContent>
                  <TabsContent value="jsonschema" className="mt-4 space-y-3">
                    <p className="text-sm text-muted-foreground">
                      Paste a collection validator: <code>{'{ "$jsonSchema": { … } }'}</code>, a whole
                      <code> validator</code>, a map of <code>{'{ "collection": schema }'}</code>, or the output of
                      <code> db.getCollectionInfos()</code>. <code>bsonType</code>, <code>properties</code>,
                      <code> required</code>, <code>items</code>, <code>enum</code> and <code>description</code> are read.
                    </p>
                    <div className="flex items-center gap-2">
                      <label htmlFor="import-schema-name" className="text-sm shrink-0">Collection name</label>
                      <Input
                        id="import-schema-name"
                        value={collectionName}
                        onChange={(e) => setCollectionName(e.target.value)}
                        placeholder="users"
                        className="h-8"
                      />
                    </div>
                  </TabsContent>
                  <TabsContent value="sql" className="mt-4 space-y-4">
                    <p className="text-sm text-muted-foreground">
                      {isSupabase
                        ? "Import a Supabase schema: a database dump, or your migration or schema files pasted one after another."
                        : `Import a diagram from a ${dbTypeDisplay[selectedDbType]} \`CREATE TABLE\` script.`}
                    </p>
                    <Alert className="p-3 sm:p-4">
                      <Terminal className="h-4 w-4" />
                      <AlertTitle className="text-sm sm:text-base">How to get your {isSupabase ? "Supabase" : dbTypeDisplay[selectedDbType]} schema</AlertTitle>
                      <AlertDescription className="space-y-2 text-xs sm:text-sm">
                        {isSupabase ? (
                          <>
                            <p className="text-xs sm:text-sm">
                              With the Supabase CLI linked to your project, dump the schema:
                            </p>
                            <pre className="mt-2 p-2 bg-muted rounded-md text-[11px] sm:text-xs font-mono w-full max-w-full whitespace-pre-wrap break-words">
                              <code>supabase db dump -f schema.sql</code>
                            </pre>
                            <p className="text-xs sm:text-sm">
                              Files from <code>supabase/schemas</code> or <code>supabase/migrations</code> work too, pasted in order.
                              Row level security, policies and enums are read; functions, triggers, views and extensions are kept
                              and written back on export. Foreign keys to <code>auth.users</code> show it as a read-only table.
                            </p>
                          </>
                        ) : selectedDbType === "mysql" ? (
                          <>
                            <p className="text-xs sm:text-sm">
                              You can generate a schema file from your database using the `mysqldump` command.
                              Run the following command in your terminal:
                            </p>
                            <pre className="mt-2 p-2 bg-muted rounded-md text-[11px] sm:text-xs font-mono w-full max-w-full whitespace-pre-wrap break-words">
                              <code>
                                mysqldump --no-data -u [username] -p [database_name] &gt; schema.sql
                              </code>
                            </pre>
                            <p className="text-xs sm:text-sm">
                              Replace `[username]` and `[database_name]` with your database credentials.
                              The `--no-data` flag ensures only the table structure is exported.
                            </p>
                          </>
                        ) : selectedDbType === "postgres" ? (
                          <>
                            <p className="text-xs sm:text-sm">
                              You can generate a schema file from your PostgreSQL database using the `pg_dump` command.
                              Run the following command in your terminal:
                            </p>
                            <pre className="mt-2 p-2 bg-muted rounded-md text-[11px] sm:text-xs font-mono w-full max-w-full whitespace-pre-wrap break-words">
                              <code>
                                pg_dump -U [username] -s [database_name] &gt; schema.sql
                              </code>
                            </pre>
                            <p className="text-xs sm:text-sm">
                              Replace `[username]` and `[database_name]` with your database credentials.
                              The `-s` flag ensures only the schema (table structure) is exported.
                            </p>
                          </>
                        ) : selectedDbType === "mssql" ? (
                          <>
                            <p className="text-xs sm:text-sm">
                              In SQL Server Management Studio, right-click your database and choose
                              Tasks &rarr; Generate Scripts, select the tables, and save the script as a single file.
                              From the command line you can use `mssql-scripter`:
                            </p>
                            <pre className="mt-2 p-2 bg-muted rounded-md text-[11px] sm:text-xs font-mono w-full max-w-full whitespace-pre-wrap break-words">
                              <code>
                                mssql-scripter -S [server] -d [database_name] -U [username] --schema-only &gt; schema.sql
                              </code>
                            </pre>
                            <p className="text-xs sm:text-sm">
                              Scripts from `dotnet ef migrations script` and hand-written `CREATE TABLE` statements work too.
                              Only tables, keys, indexes and descriptions are imported; views, procedures and data are skipped.
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="text-xs sm:text-sm">
                              You can extract a SQLite schema using the `sqlite3` command-line tool:
                            </p>
                            <pre className="mt-2 p-2 bg-muted rounded-md text-[11px] sm:text-xs font-mono w-full max-w-full whitespace-pre-wrap break-words">
                              <code>
                                sqlite3 [database].db &quot;.schema&quot; &gt; schema.sql
                              </code>
                            </pre>
                            <p className="text-xs sm:text-sm">
                              Paste the contents of `schema.sql` here. Only the schema is imported; table data is not required.
                            </p>
                          </>
                        )}
                      </AlertDescription>
                    </Alert>
                    <FormField
                      control={form.control}
                      name="reorganizeAfterImport"
                      render={({ field }) => (
                        <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                          <FormControl>
                            <Checkbox
                              checked={field.value ?? false}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                          <div className="space-y-1 leading-none">
                            <FormLabel>
                              Auto-organize tables by relationships
                            </FormLabel>
                            <p className="text-sm text-muted-foreground">
                              Automatically arrange tables based on their foreign key relationships for better visualization
                            </p>
                          </div>
                        </FormItem>
                      )}
                    />
                    {isParsing && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>Importing SQL…</span>
                          <span>{progressLabel}</span>
                        </div>
                        <Progress value={progress} />
                      </div>
                    )}
                  </TabsContent>
                  <TabsContent value="dbml" className="mt-4 space-y-4">
                    <p className="text-sm text-muted-foreground">
                      Import a diagram from a DBML script.
                    </p>
                    <FormField
                      control={form.control}
                      name="reorganizeAfterImport"
                      render={({ field }) => (
                        <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                          <FormControl>
                            <Checkbox
                              checked={field.value ?? false}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                          <div className="space-y-1 leading-none">
                            <FormLabel>
                              Auto-organize tables by relationships
                            </FormLabel>
                            <p className="text-sm text-muted-foreground">
                              Automatically arrange tables based on their foreign key relationships
                            </p>
                          </div>
                        </FormItem>
                      )}
                    />
                    {isParsing && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>Importing DBML…</span>
                          <span>{progressLabel}</span>
                        </div>
                        <Progress value={progress} />
                      </div>
                    )}
                  </TabsContent>
                </Tabs>
              )}

              {uiStep === 2 && (
                <FormField
                  control={form.control}
                  name="content"
                  render={({ field }) => (
                    <FormItem>
                      {content ? (
                        <div>
                          <div className="flex justify-between items-center mb-2">
                            <FormLabel>
                              {contentLabel}
                            </FormLabel>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => form.setValue("content", "")}
                            >
                              Clear and re-upload
                            </Button>
                          </div>
                          <FormControl>
                            <Textarea
                              placeholder={`Paste content, upload a file, or drag and drop here...`}
                              className="min-h-[200px] font-mono"
                              {...field}
                              ref={(element) => {
                                field.ref(element);
                                contentRef.current = element;
                              }}
                              onChange={(event) => {
                                setImportError(null);
                                field.onChange(event);
                              }}
                              aria-invalid={importError ? true : undefined}
                              aria-describedby={importError ? "import-error" : undefined}
                            />
                          </FormControl>
                          {importError && (
                            <div id="import-error" role="alert" className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                              <p className="font-medium">Couldn&apos;t import this content</p>
                              <p className="mt-1 whitespace-pre-wrap break-words font-mono text-xs">{importError.message}</p>
                              {importError.line !== undefined && (
                                <Button type="button" variant="outline" size="sm" className="mt-2 h-7 text-xs" onClick={() => goToLine(importError.line ?? 1)}>
                                  Go to line {importError.line}
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div
                          {...getRootProps({
                            className: cn(
                              "relative border-2 border-dashed rounded-lg p-4 transition-colors h-[240px] flex flex-col items-center justify-center text-center cursor-pointer",
                              isDragActive ? "border-primary bg-primary/10" : "border-border hover:border-primary/50"
                            )
                          })}
                        >
                          <input {...getInputProps()} />
                          <Upload className="h-8 w-8 text-muted-foreground mb-2" />
                          {isDragActive ? (
                            <p className="text-lg font-semibold text-primary">Drop the file here...</p>
                          ) : (
                            <>
                              <p className="text-muted-foreground mb-2">
                                Drag & drop a file here, or click to select a file
                              </p>
                              <p className="text-xs text-muted-foreground">
                                (Only {acceptedExtensions.map((ext) => `*${ext}`).join(", ")} files will be accepted)
                              </p>
                            </>
                          )}
                        </div>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>
            <DialogFooter className="mt-3 shrink-0 sm:mt-4">
              {uiStep === 1 ? (
                <Button
                  type="button"
                  disabled={!nameValue?.trim()}
                  onClick={() => {
                    const name = form.getValues("name").trim();
                    if (!name) {
                      form.trigger("name");
                      showError("Please enter a diagram name to continue.");
                      return;
                    }
                    setUiStep(2);
                  }}
                >
                  Next
                </Button>
              ) : (
                <div className="flex w-full gap-2">
                  <Button type="button" variant="outline" onClick={() => setUiStep(1)}>
                    Back
                  </Button>
                  <Button type="submit" disabled={isParsing || !content} className="flex-1">
                    {isParsing ? "Importing…" : "Import Diagram"}
                  </Button>
                </div>
              )}
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
