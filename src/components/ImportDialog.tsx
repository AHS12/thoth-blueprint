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
import { cancelImport, isImportRunning, runImport, useImportJob } from "@/store/importJob";
import { showError, showInfo } from "@/utils/toast";
import { i18n } from "@/i18n";
import { formatList } from "@/i18n/format";
import { Trans, useTranslation } from "react-i18next";
import { collectionsFromDocuments, collectionsFromJsonSchema, collectionsToDiagramData } from "@/lib/document/inferSchema";
import { firestoreCollectionsFromDocuments, firestoreCollectionsFromIndexes, firestoreCollectionsToDiagramData } from "@/lib/document/firestoreImport";
import { zodResolver } from "@hookform/resolvers/zod";
import { Braces, Database, FileJson, FileText, ShieldCheck, Terminal, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SelectableCard, SelectableCardGroup } from "./SelectableCard";
import { useDropzone } from "react-dropzone";
import { useForm } from "react-hook-form";
import * as z from "zod";

const formSchema = z.object({
  // The messages are looked up when validation runs, so they follow the interface language.
  name: z.string({ errorMap: () => ({ message: i18n.t("io:import.validation.nameRequired") }) }).trim().min(1),
  /** A database card: a dialect, or Supabase (PostgreSQL with the Supabase profile). */
  dbType: z.enum(DATABASE_CHOICE_KEYS),
  importType: z.enum(["json", "sql", "dbml", "documents", "jsonschema", "firestoreIndexes", "pbSchema"]),
  content: z.string({ errorMap: () => ({ message: i18n.t("io:import.validation.contentRequired") }) }).min(1),
  reorganizeAfterImport: z.boolean().optional(),
});

/** `<code>` inside translated sentences. */
const CODE = { code: <code /> };
// Samples and names shown as they are, in every language.
const SUPABASE = "Supabase";
const SUPABASE_POSTGRES = "Supabase (PostgreSQL)";
const JSON_FORMAT = "JSON";
/** Shell commands in the "How to get your schema" help. */
const DUMP_COMMAND = {
  supabase: "supabase db dump -f schema.sql",
  mysql: "mysqldump --no-data -u [username] -p [database_name] > schema.sql",
  postgres: "pg_dump -U [username] -s [database_name] > schema.sql",
  mssql: "mssql-scripter -S [server] -d [database_name] -U [username] --schema-only > schema.sql",
  sqlite: 'sqlite3 [database].db ".schema" > schema.sql',
} as const;
const PB_SCHEMA_FILE = "pb_schema.json";
const FIRESTORE_INDEXES_FILE = "firestore.indexes.json";
const COLLECTION_PLACEHOLDER = "users";
const FIRESTORE_MAP_EXAMPLE = '{ "users": { "<docId>": { … } } }';
const FIRESTORE_LIST_EXAMPLE = '{ "users": [ … ] }';
const MONGO_SEVERAL_EXAMPLE = '{ "users": [ … ], "orders": [ … ] }';
const MONGO_OID_EXAMPLE = '{"$oid": …}';
const MONGO_DATE_EXAMPLE = '{"$date": …}';
const JSON_SCHEMA_EXAMPLE = '{ "$jsonSchema": { … } }';
const JSON_SCHEMA_MAP_EXAMPLE = '{ "collection": schema }';

interface ImportDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

/**
 * The import runs as a job in `store/importJob`, not inside this dialog: the dialog can be closed
 * while a large import runs (an indicator then shows its progress), and reopening it shows the
 * running import, or the error of a failed one.
 */
export function ImportDialog({ isOpen, onOpenChange }: ImportDialogProps) {
  const { t } = useTranslation(["io", "common"]);
  const [activeTab, setActiveTab] = useState("json");
  const job = useImportJob((state) => state.job);
  const isParsing = job?.status === "running";
  const progress = job?.progress ?? 0;
  const progressLabel = job?.label ?? "";
  const [uiStep, setUiStep] = useState<1 | 2>(1);
  /** MongoDB: name for a collection imported from a plain array of documents. */
  const [collectionName, setCollectionName] = useState("");
  // The error of the last import, shown next to the content; editing the content clears it.
  const importError = job?.status === "failed" ? job.error ?? null : null;
  const setImportError = (value: null) => {
    if (value === null) useImportJob.getState().clearJob();
  };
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
    activeTab === "json" ? t("import.contentLabel.json")
      : activeTab === "dbml" ? t("import.contentLabel.dbml")
        : activeTab === "documents" ? t("import.contentLabel.documents")
          : activeTab === "jsonschema" ? "$jsonSchema"
            : activeTab === "firestoreIndexes" ? FIRESTORE_INDEXES_FILE
              : activeTab === "pbSchema" ? PB_SCHEMA_FILE
                : t("import.contentLabel.sql");
  const acceptedExtensions = useMemo(() =>
    activeTab === "dbml" ? [".dbml"]
      : activeTab === "sql" ? [".sql"]
        : activeTab === "documents" ? [".json", ".ndjson", ".jsonl"]
          : [".json"], [activeTab]);

  const handleFileRead = useCallback((file: File) => {
    if (!acceptedExtensions.some((ext) => file.name.toLowerCase().endsWith(ext))) {
      showError(t("import.invalidFileType", { extensions: acceptedExtensions.join(" / ") }));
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
  }, [activeTab, acceptedExtensions, collectionName, form, t]);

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
      form.setValue("name", t("defaultName", { database: choice.label }));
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

  // Tell the job whether the dialog is open, so a finished import opens the diagram only if it is.
  useEffect(() => {
    useImportJob.getState().setDialogOpen(isOpen);
  }, [isOpen]);
  useEffect(() => () => useImportJob.getState().setDialogOpen(false), []);

  // When the import this dialog started has finished, start fresh (and close, if still open).
  const startedJobId = useRef<number | null>(null);
  useEffect(() => {
    if (!job || job.id !== startedJobId.current || job.status !== "done") return;
    startedJobId.current = null;
    form.reset();
    setActiveTab("json");
    setUiStep(1);
    setCollectionName("");
    autoNamedRef.current = false;
    useImportJob.getState().clearJob();
    if (isOpen) onOpenChange(false);
  }, [job, isOpen, onOpenChange, form]);

  async function onSubmit(values: z.infer<typeof formSchema>) {
    if (isImportRunning()) {
      showInfo(t("import.alreadyRunning"));
      return;
    }
    const choice = databaseChoice(values.dbType);
    const dbType: DatabaseType = choice.dbType;
    const isDocumentSource = values.importType === "documents" || values.importType === "jsonschema" || values.importType === "firestoreIndexes" || values.importType === "pbSchema";
    if (isDocumentSource ? !getDialect(dbType).documentImport : values.importType !== "json" && !getDialect(dbType).ddlImport) {
      showError(t("import.sourceUnavailable", { database: dbTypeDisplay[dbType] }));
      return;
    }
    const fallbackName = collectionName.trim() || "collection";
    useImportJob.getState().clearJob();
    const running = runImport(values.name, async (signal, report) => {
      let diagramData: Diagram['data'];
      let message: string | undefined;
      const reorganize = values.reorganizeAfterImport;

      if (values.importType === "json") {
        diagramData = importFromJson(values.content);
      } else if (values.importType === "pbSchema") {
        const { collections, legacy } = parsePocketBaseCollections(values.content);
        const result = pocketBaseToDiagramData(collections);
        diagramData = result.data;
        const counts = {
          collections: t("counts.collection", { count: collections.length }),
          relations: t("counts.relation", { count: result.relations }),
        };
        message = result.relations
          ? t(legacy ? "import.summary.pocketBaseRelationsLegacy" : "import.summary.pocketBaseRelations", counts)
          : t(legacy ? "import.summary.pocketBaseLegacy" : "import.summary.pocketBase", counts);
      } else if (values.importType === "sql" && choice.platform === "supabase") {
        report(0, t("import.progress.readingSupabase"));
        const { parseSupabaseSql } = await import("../lib/supabase/supabaseImport");
        const result = await parseSupabaseSql(values.content, report, reorganize, signal);
        diagramData = result.data;
        const { tables, policies, rlsTables, kept } = result.stats;
        const items = formatList([
          t("counts.table", { count: tables }),
          ...(rlsTables ? [t("import.summary.supabaseRls", { count: rlsTables })] : []),
          ...(policies ? [t("counts.policy", { count: policies })] : []),
        ]);
        message = kept
          ? t("import.summary.supabaseKept", { items, count: kept })
          : t("import.summary.supabase", { items });
      } else if (isDocumentSource && dbType === "firestore") {
        const collections = values.importType === "firestoreIndexes"
          ? firestoreCollectionsFromIndexes(values.content)
          : firestoreCollectionsFromDocuments(values.content, fallbackName);
        const result = firestoreCollectionsToDiagramData(collections);
        diagramData = result.data;
        const subcollections = collections.filter((c) => c.parentKey).length;
        const counts = {
          collections: t("counts.collection", { count: collections.length }),
          subcollections: t("counts.subcollection", { count: subcollections }),
          references: t("counts.reference", { count: result.linked }),
        };
        message = subcollections
          ? t(result.linked ? "import.summary.firestoreSubcollectionsLinked" : "import.summary.firestoreSubcollections", counts)
          : t(result.linked ? "import.summary.firestoreLinked" : "import.summary.firestore", counts);
      } else if (isDocumentSource) {
        const collections = values.importType === "documents"
          ? collectionsFromDocuments(values.content, fallbackName)
          : collectionsFromJsonSchema(values.content, fallbackName);
        const result = collectionsToDiagramData(collections);
        diagramData = result.data;
        const counts = {
          collections: t("counts.collection", { count: collections.length }),
          references: t("counts.reference", { count: result.linked }),
        };
        message = t(result.linked ? "import.summary.documentsLinked" : "import.summary.documents", counts);
      } else if (values.importType === "sql") {
        if (dbType === 'mysql') {
          diagramData = await parseMySqlDdlAsync(values.content, report, reorganize, signal);
        } else if (dbType === 'postgres') {
          const { parsePostgreSqlDdlAsync } = await import('../lib/importer/postgres-ddl-parser');
          diagramData = await parsePostgreSqlDdlAsync(values.content, report, reorganize, signal);
        } else if (dbType === "sqlite") {
          const { parseSqliteDdlAsync } = await import("../lib/importer/sqlite-ddl-parser");
          diagramData = await parseSqliteDdlAsync(values.content, report, reorganize, signal);
        } else if (dbType === "mssql") {
          const { parseMsSqlDdlAsync } = await import("../lib/importer/mssql-ddl-parser");
          diagramData = await parseMsSqlDdlAsync(values.content, report, reorganize, signal);
        } else {
          throw new Error(t("import.ddlUnsupported", { database: dbType }));
        }
        const tables = diagramData.nodes.length;
        message = t("import.summary.sql", {
          tables: t("counts.table", { count: tables }),
          relationships: t("counts.relationship", { count: diagramData.edges.length }),
        });
      } else if (values.importType === "dbml") {
        report(0, t("import.progress.startingDbml"));
        const { parseDbmlAsync } = await import("@/lib/importer/dbml-parser");
        diagramData = await parseDbmlAsync(values.content, report, reorganize, signal);
      } else {
        throw new Error(t("import.invalidType"));
      }

      if (choice.platform && !diagramData.platform) diagramData = { ...diagramData, platform: choice.platform };
      return { name: values.name, dbType, data: diagramData, ...(message ? { message } : {}) };
    });
    startedJobId.current = useImportJob.getState().job?.id ?? null;
    await running;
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
          <DialogTitle>{t("import.title")}</DialogTitle>
          <DialogDescription>
            {t("import.description")}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
            {/* Scrollable content area to keep dialog height-aware */}
            <div className="min-h-0 flex-1 overflow-y-auto px-1 space-y-4">
              {/* The running import (this dialog's, or one started before it was reopened). */}
              {isParsing && job && (
                <div className="space-y-2 rounded-lg border bg-muted/40 p-3" role="status" aria-live="polite">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium" title={job.name}>{t("import.running.title", { name: job.name })}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{progress}%</span>
                  </div>
                  <Progress value={progress} />
                  <p className="text-xs text-muted-foreground">
                    {progressLabel ? t("import.running.hintWithLabel", { label: progressLabel }) : t("import.running.hint")}
                  </p>
                </div>
              )}
              {uiStep === 1 && (
                <div className="space-y-3 px-0 sm:px-4 md:px-6 pb-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium">{t("import.step1.title")}</h3>
                    <span className="text-xs text-muted-foreground">{t("import.step1.subtitle")}</span>
                  </div>
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("import.step1.nameLabel")}</FormLabel>
                        <FormControl>
                          <Input
                            placeholder={t("import.step1.namePlaceholder")}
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
                    <FormLabel>{t("import.step1.database")}</FormLabel>
                    <SelectableCardGroup label={t("import.step1.database")} className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-3">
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
                    <h3 className="text-sm font-medium">{t("import.step2.title")}</h3>
                    <span className="text-xs text-muted-foreground">{supportsDdlImport ? t("import.step2.sourcesAll") : JSON_FORMAT}</span>
                  </div>
                  {/* Summary of selections from Step 1 */}
                  <div className="flex items-center justify-between rounded-md border p-3 bg-muted/30">
                    <div className="flex items-center gap-3">
                      <DatabaseTypeIcon dbType={selectedDbType} platform={selectedChoice.platform} className="h-5" />
                      <div className="text-sm">
                        <div className="font-medium">{form.getValues("name") || t("import.step2.untitled")}</div>
                        <div className="text-muted-foreground">
                          {t("import.step2.database", { database: isSupabase ? SUPABASE_POSTGRES : dbTypeDisplay[selectedDbType] })}
                        </div>
                      </div>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => setUiStep(1)}>
                      {t("common:actions.change")}
                    </Button>
                  </div>
                  <SelectableCardGroup label={t("import.step2.sourceGroup")} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <SelectableCard
                      selected={activeTab === "json"}
                      onSelect={() => handleTabChange("json")}
                    >
                      <CardHeader className="flex items-center gap-3 py-3">
                        <FileJson className="h-5 w-5" />
                        <div>
                          <CardTitle className="text-base">{t("import.sources.json")}</CardTitle>
                          <CardDescription className="text-xs">{t("import.sources.jsonDescription")}</CardDescription>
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
                          <CardTitle className="text-base">{t("import.sources.pbSchema")}</CardTitle>
                          <CardDescription className="text-xs">{PB_SCHEMA_FILE}</CardDescription>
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
                          <CardTitle className="text-base">{t("import.sources.documents")}</CardTitle>
                          <CardDescription className="text-xs">{isFirestore ? t("import.sources.documentsFirestore") : t("import.sources.documentsMongo")}</CardDescription>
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
                          <CardTitle className="text-base">{t("import.sources.firestoreIndexes")}</CardTitle>
                          <CardDescription className="text-xs">{FIRESTORE_INDEXES_FILE}</CardDescription>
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
                          <CardTitle className="text-base">{t("import.sources.jsonSchema")}</CardTitle>
                          <CardDescription className="text-xs">{t("import.sources.jsonSchemaDescription")}</CardDescription>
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
                          <CardTitle className="text-base">{t("import.sources.sql")}</CardTitle>
                          <CardDescription className="text-xs">{isSupabase ? t("import.sources.sqlSupabase") : t("import.sources.sqlDialect", { database: dbTypeDisplay[selectedDbType] })}</CardDescription>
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
                          <CardTitle className="text-base">{t("import.sources.dbml")}</CardTitle>
                          <CardDescription className="text-xs">{t("import.sources.dbmlDescription")}</CardDescription>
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
                      {t("import.tabs.json")}
                    </p>
                  </TabsContent>
                  <TabsContent value="documents" className="mt-4 space-y-3">
                    <p className="text-sm text-muted-foreground">
                      <Trans t={t} i18nKey="import.tabs.documents" components={CODE} />
                    </p>
                    {isFirestore ? (
                    <ul className="text-xs text-muted-foreground list-disc ps-5 space-y-1">
                      <li><Trans t={t} i18nKey="import.tabs.documentsFirestore.shape" components={CODE} values={{ map: FIRESTORE_MAP_EXAMPLE, list: FIRESTORE_LIST_EXAMPLE }} /></li>
                      <li><Trans t={t} i18nKey="import.tabs.documentsFirestore.subcollections" components={CODE} /></li>
                      <li><Trans t={t} i18nKey="import.tabs.documentsFirestore.values" components={CODE} /></li>
                    </ul>
                    ) : (
                    <ul className="text-xs text-muted-foreground list-disc ps-5 space-y-1">
                      <li><Trans t={t} i18nKey="import.tabs.documentsMongo.shape" components={CODE} /></li>
                      <li><Trans t={t} i18nKey="import.tabs.documentsMongo.several" components={CODE} values={{ example: MONGO_SEVERAL_EXAMPLE }} /></li>
                      <li><Trans t={t} i18nKey="import.tabs.documentsMongo.extended" components={CODE} values={{ oid: MONGO_OID_EXAMPLE, date: MONGO_DATE_EXAMPLE }} /></li>
                    </ul>
                    )}
                    <div className="flex items-center gap-2">
                      <label htmlFor="import-collection-name" className="text-sm shrink-0">{t("import.tabs.collectionName")}</label>
                      <Input
                        id="import-collection-name"
                        value={collectionName}
                        onChange={(e) => setCollectionName(e.target.value)}
                        placeholder={COLLECTION_PLACEHOLDER}
                        className="h-8"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">{t("import.tabs.collectionNameHint")}</p>
                  </TabsContent>
                  <TabsContent value="pbSchema" className="mt-4 space-y-3">
                    <p className="text-sm text-muted-foreground">
                      <Trans t={t} i18nKey="import.tabs.pbSchema" components={CODE} />
                    </p>
                    <ul className="text-xs text-muted-foreground list-disc ps-5 space-y-1">
                      <li><Trans t={t} i18nKey="import.tabs.pbSchemaNotes.versions" components={CODE} /></li>
                      <li>{t("import.tabs.pbSchemaNotes.ids")}</li>
                      <li>{t("import.tabs.pbSchemaNotes.settings")}</li>
                    </ul>
                  </TabsContent>
                  <TabsContent value="firestoreIndexes" className="mt-4 space-y-3">
                    <p className="text-sm text-muted-foreground">
                      <Trans t={t} i18nKey="import.tabs.firestoreIndexes" components={CODE} />
                    </p>
                  </TabsContent>
                  <TabsContent value="jsonschema" className="mt-4 space-y-3">
                    <p className="text-sm text-muted-foreground">
                      <Trans t={t} i18nKey="import.tabs.jsonSchema" components={CODE} values={{ example: JSON_SCHEMA_EXAMPLE, map: JSON_SCHEMA_MAP_EXAMPLE }} />
                    </p>
                    <div className="flex items-center gap-2">
                      <label htmlFor="import-schema-name" className="text-sm shrink-0">{t("import.tabs.collectionName")}</label>
                      <Input
                        id="import-schema-name"
                        value={collectionName}
                        onChange={(e) => setCollectionName(e.target.value)}
                        placeholder={COLLECTION_PLACEHOLDER}
                        className="h-8"
                      />
                    </div>
                  </TabsContent>
                  <TabsContent value="sql" className="mt-4 space-y-4">
                    <p className="text-sm text-muted-foreground">
                      {isSupabase
                        ? t("import.tabs.sqlSupabase")
                        : t("import.tabs.sqlDialect", { database: dbTypeDisplay[selectedDbType] })}
                    </p>
                    <Alert className="p-3 sm:p-4">
                      <Terminal className="h-4 w-4" />
                      <AlertTitle className="text-sm sm:text-base">{t("import.howTo.title", { database: isSupabase ? SUPABASE : dbTypeDisplay[selectedDbType] })}</AlertTitle>
                      <AlertDescription className="space-y-2 text-xs sm:text-sm">
                        {isSupabase ? (
                          <>
                            <p className="text-xs sm:text-sm">
                              {t("import.howTo.supabaseIntro")}
                            </p>
                            <pre className="mt-2 p-2 bg-muted rounded-md text-[11px] sm:text-xs font-mono w-full max-w-full whitespace-pre-wrap break-words">
                              <code>{DUMP_COMMAND.supabase}</code>
                            </pre>
                            <p className="text-xs sm:text-sm">
                              <Trans t={t} i18nKey="import.howTo.supabaseNotes" components={CODE} />
                            </p>
                          </>
                        ) : selectedDbType === "mysql" ? (
                          <>
                            <p className="text-xs sm:text-sm">
                              {t("import.howTo.mysqlIntro")}
                            </p>
                            <pre className="mt-2 p-2 bg-muted rounded-md text-[11px] sm:text-xs font-mono w-full max-w-full whitespace-pre-wrap break-words">
                              <code>{DUMP_COMMAND.mysql}</code>
                            </pre>
                            <p className="text-xs sm:text-sm">
                              {t("import.howTo.mysqlNotes")}
                            </p>
                          </>
                        ) : selectedDbType === "postgres" ? (
                          <>
                            <p className="text-xs sm:text-sm">
                              {t("import.howTo.postgresIntro")}
                            </p>
                            <pre className="mt-2 p-2 bg-muted rounded-md text-[11px] sm:text-xs font-mono w-full max-w-full whitespace-pre-wrap break-words">
                              <code>{DUMP_COMMAND.postgres}</code>
                            </pre>
                            <p className="text-xs sm:text-sm">
                              {t("import.howTo.postgresNotes")}
                            </p>
                          </>
                        ) : selectedDbType === "mssql" ? (
                          <>
                            <p className="text-xs sm:text-sm">
                              {t("import.howTo.mssqlIntro")}
                            </p>
                            <pre className="mt-2 p-2 bg-muted rounded-md text-[11px] sm:text-xs font-mono w-full max-w-full whitespace-pre-wrap break-words">
                              <code>{DUMP_COMMAND.mssql}</code>
                            </pre>
                            <p className="text-xs sm:text-sm">
                              {t("import.howTo.mssqlNotes")}
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="text-xs sm:text-sm">
                              {t("import.howTo.sqliteIntro")}
                            </p>
                            <pre className="mt-2 p-2 bg-muted rounded-md text-[11px] sm:text-xs font-mono w-full max-w-full whitespace-pre-wrap break-words">
                              <code>{DUMP_COMMAND.sqlite}</code>
                            </pre>
                            <p className="text-xs sm:text-sm">
                              {t("import.howTo.sqliteNotes")}
                            </p>
                          </>
                        )}
                      </AlertDescription>
                    </Alert>
                    <FormField
                      control={form.control}
                      name="reorganizeAfterImport"
                      render={({ field }) => (
                        <FormItem className="flex flex-row items-start space-x-3 rtl:space-x-reverse space-y-0">
                          <FormControl>
                            <Checkbox
                              checked={field.value ?? false}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                          <div className="space-y-1 leading-none">
                            <FormLabel>
                              {t("import.reorganize.label")}
                            </FormLabel>
                            <p className="text-sm text-muted-foreground">
                              {t("import.reorganize.descriptionSql")}
                            </p>
                          </div>
                        </FormItem>
                      )}
                    />
                  </TabsContent>
                  <TabsContent value="dbml" className="mt-4 space-y-4">
                    <p className="text-sm text-muted-foreground">
                      {t("import.tabs.dbml")}
                    </p>
                    <FormField
                      control={form.control}
                      name="reorganizeAfterImport"
                      render={({ field }) => (
                        <FormItem className="flex flex-row items-start space-x-3 rtl:space-x-reverse space-y-0">
                          <FormControl>
                            <Checkbox
                              checked={field.value ?? false}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                          <div className="space-y-1 leading-none">
                            <FormLabel>
                              {t("import.reorganize.label")}
                            </FormLabel>
                            <p className="text-sm text-muted-foreground">
                              {t("import.reorganize.descriptionDbml")}
                            </p>
                          </div>
                        </FormItem>
                      )}
                    />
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
                              {t("import.content.clear")}
                            </Button>
                          </div>
                          <FormControl>
                            <Textarea
                              placeholder={t("import.content.placeholder")}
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
                              <p className="font-medium">{t("import.content.errorTitle")}</p>
                              <p className="mt-1 whitespace-pre-wrap break-words font-mono text-xs">{importError.message}</p>
                              {importError.line !== undefined && (
                                <Button type="button" variant="outline" size="sm" className="mt-2 h-7 text-xs" onClick={() => goToLine(importError.line ?? 1)}>
                                  {t("import.content.goToLine", { line: importError.line })}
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
                            <p className="text-lg font-semibold text-primary">{t("import.content.drop")}</p>
                          ) : (
                            <>
                              <p className="text-muted-foreground mb-2">
                                {t("import.content.dropzone")}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {t("import.content.accepted", { extensions: acceptedExtensions.map((ext) => `*${ext}`).join(", ") })}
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
              {isParsing && uiStep === 1 ? (
                // Reopened while an import runs: the form is for a new import, so offer the cancel here too.
                <Button type="button" variant="outline" className="w-full" onClick={cancelImport}>
                  {t("import.cancel")}
                </Button>
              ) : uiStep === 1 ? (
                <Button
                  type="button"
                  disabled={!nameValue?.trim()}
                  onClick={() => {
                    const name = form.getValues("name").trim();
                    if (!name) {
                      form.trigger("name");
                      showError(t("import.validation.nameToContinue"));
                      return;
                    }
                    setUiStep(2);
                  }}
                >
                  {t("common:actions.next")}
                </Button>
              ) : (
                <div className="flex w-full gap-2">
                  <Button type="button" variant="outline" onClick={() => setUiStep(1)}>
                    {t("common:actions.back")}
                  </Button>
                  {isParsing ? (
                    <Button type="button" variant="outline" className="flex-1" onClick={cancelImport}>
                      {t("import.cancel")}
                    </Button>
                  ) : (
                    <Button type="submit" disabled={!content} className="flex-1">
                      {t("import.submit")}
                    </Button>
                  )}
                </div>
              )}
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
