import { DatabasePicker } from "@/components/DatabasePicker";
import { DATABASE_CHOICES, databaseChoice, type DatabaseChoiceKey } from "@/components/databaseChoices";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useFormat } from "@/i18n/hooks";
import { conversionTargets, convertDiagram, type ConversionResult } from "@/lib/convert";
import { diagramTypeLabel } from "@/lib/db-types";
import { getDialect } from "@/lib/dialects";
import { type Diagram } from "@/lib/types";
import { useStore } from "@/store/store";
import { showError, showSuccess } from "@/utils/toast";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Names shown before "and N more", and the most shown once expanded (large schemas have thousands). */
const PREVIEW_ITEMS = 4;
const MAX_ITEMS = 200;

interface ConvertDatabaseDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  diagram: Diagram;
}

/** File → Convert Database: pick a target, review what changes, then create a converted copy. */
export function ConvertDatabaseDialog({ isOpen, onOpenChange, diagram }: ConvertDatabaseDialogProps) {
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] flex-col sm:w-full sm:max-w-2xl md:max-w-3xl lg:max-w-4xl">
        {/* Its own component, so the conversion only runs while the dialog is open. */}
        <ConvertForm openedFor={diagram} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ConvertForm({ openedFor, onClose }: { openedFor: Diagram; onClose: () => void }) {
  // Kept from when the dialog opened: creating the copy switches the editor to it before this closes.
  const [diagram] = useState(openedFor);
  const { t } = useTranslation(["convert", "common"]);
  const { formatList } = useFormat();
  const diagrams = useStore((state) => state.diagrams);
  const targets = useMemo(() => {
    const dbTypes = conversionTargets(diagram.dbType);
    return DATABASE_CHOICES.filter((choice) => !choice.platform && dbTypes.includes(choice.dbType));
  }, [diagram.dbType]);
  const [target, setTarget] = useState<DatabaseChoiceKey>(targets[0]?.key ?? "mongodb");
  // Null until the person types: the suggested name follows the target.
  const [typedName, setTypedName] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const takenNames = useMemo(() => new Set(diagrams.filter((d) => !d.deletedAt).map((d) => d.name)), [diagrams]);
  const choice = databaseChoice(target);
  const suggestedName = useMemo(() => {
    // A converted copy converted again: "Shop (MySQL)" becomes "Shop (SQLite)".
    const suffix = ` (${diagramTypeLabel(diagram)})`;
    const original = diagram.name.endsWith(suffix) ? diagram.name.slice(0, -suffix.length) : diagram.name;
    const base = `${original} (${choice.label})`;
    if (!takenNames.has(base)) return base;
    for (let n = 2; ; n++) if (!takenNames.has(`${base} ${n}`)) return `${base} ${n}`;
  }, [diagram, choice.label, takenNames]);
  const name = typedName ?? suggestedName;
  const trimmedName = name.trim() || suggestedName;
  const isNameTaken = takenNames.has(trimmedName);

  // Deferred, so the chosen card is marked at once even while a large schema converts.
  const reviewed = useDeferredValue(choice.dbType);
  const outcome = useMemo((): { result: ConversionResult } | { error: string } => {
    try {
      return { result: convertDiagram(diagram, reviewed) };
    } catch (error) {
      console.error("Conversion failed:", error);
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }, [diagram, reviewed]);
  const isStale = reviewed !== choice.dbType;
  const result = "result" in outcome ? outcome.result : null;

  const summary = result ? summarize(result) : "";
  function summarize({ tables, relationships }: ConversionResult): string {
    return formatList(
      getDialect(reviewed).fieldReferences
        ? [t("summaryCollections", { count: tables }), t("summaryReferences", { count: relationships })]
        : [t("summaryTables", { count: tables }), t("summaryRelationships", { count: relationships })],
    );
  }

  const handleCreate = async () => {
    if (!result) return;
    setIsCreating(true);
    try {
      await useStore.getState().importDiagram({ name: trimmedName, dbType: reviewed, data: result.data });
      const created = t("created", { name: trimmedName, summary });
      showSuccess(reviewed === "mongodb" && result.relationships > 0 ? `${created} ${t("embedHint")}` : created);
      onClose();
    } catch (error) {
      showError(t("failed", { message: error instanceof Error ? error.message : String(error) }));
      setIsCreating(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("title")}</DialogTitle>
        <DialogDescription>{t("description", { source: diagramTypeLabel(diagram) })}</DialogDescription>
      </DialogHeader>
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          void handleCreate();
        }}
      >
        <div className="-mx-1 min-h-0 flex-1 space-y-6 overflow-y-auto px-1 pb-1">
          <div className="space-y-2">
            <p className="text-sm font-medium">{t("targetLabel")}</p>
            <DatabasePicker label={t("targetLabel")} value={target} onChange={setTarget} choices={targets} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="convert-name">{t("nameLabel")}</Label>
            <Input
              id="convert-name"
              value={name}
              placeholder={suggestedName}
              aria-invalid={isNameTaken}
              aria-describedby={isNameTaken ? "convert-name-error" : undefined}
              onChange={(event) => setTypedName(event.target.value)}
            />
            {isNameTaken && <p id="convert-name-error" className="text-sm font-medium text-destructive">{t("nameTaken")}</p>}
          </div>
          <section className={isStale ? "space-y-4 opacity-60" : "space-y-4"} aria-busy={isStale}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <h3 className="text-sm font-medium">{t("review")}</h3>
              <p className="text-sm text-muted-foreground">{summary}</p>
            </div>
            {"error" in outcome && <p className="text-sm text-destructive">{t("failed", { message: outcome.error })}</p>}
            {result && <Review result={result} source={diagramTypeLabel(diagram)} target={databaseChoice(reviewed).label} />}
          </section>
        </div>
        <DialogFooter className="mt-4 shrink-0 flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground sm:max-w-md">{t("schemaOnly")}</p>
          <div className="flex shrink-0 justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>{t("common:actions.cancel")}</Button>
            <Button type="submit" disabled={!result || isStale || isNameTaken || isCreating}>{t("submit")}</Button>
          </div>
        </DialogFooter>
      </form>
    </>
  );
}

function Review({ result, source, target }: { result: ConversionResult; source: string; target: string }) {
  const { t } = useTranslation("convert");
  const { warnings, notes, typeChanges } = result;
  return (
    <>
      {(warnings.length > 0 || notes.length > 0) && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3">
          <p className="flex items-center gap-2 text-sm font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
            {t("needsReview")}
          </p>
          <ul className="mt-2 space-y-3 text-sm">
            {warnings.map(({ code, items }) => (
              <li key={code}>
                {t(`warnings.${code}`)}
                <NameList names={items} />
              </li>
            ))}
            {notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
        </div>
      )}
      {typeChanges.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noTypeChanges")}</p>
      ) : (
        <div className="rounded-md border">
          <Table aria-label={t("typeChanges")}>
            <TableHeader>
              <TableRow>
                <TableHead className="h-9">{t("columnFrom", { source })}</TableHead>
                <TableHead className="h-9">{t("columnTo", { target })}</TableHead>
                <TableHead className="hidden h-9 sm:table-cell">{t("columnCount")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {typeChanges.map(({ from, to, note, columns }) => (
                <TableRow key={`${from}|${to}|${note ?? ""}`}>
                  <TableCell className="py-2 align-top"><TypeName>{from}</TypeName></TableCell>
                  <TableCell className="py-2 align-top">
                    <span className="flex items-center gap-2">
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground rtl:-scale-x-100" aria-hidden />
                      <TypeName>{to}</TypeName>
                    </span>
                    {note && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t(`typeNotes.${note}`)}</p>}
                    {/* A third column doesn't fit on a phone. */}
                    <div className="mt-1 sm:hidden"><NameList names={columns} /></div>
                  </TableCell>
                  <TableCell className="hidden py-2 align-top sm:table-cell"><NameList names={columns} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}

function TypeName({ children }: { children: ReactNode }) {
  return <code className="block font-mono text-xs">{children}</code>;
}

/** Table, column or index names: a few, and the rest on request. */
function NameList({ names }: { names: string[] }) {
  const { t } = useTranslation("convert");
  const [isExpanded, setIsExpanded] = useState(false);
  const shown = names.slice(0, isExpanded ? MAX_ITEMS : PREVIEW_ITEMS);
  const hidden = names.length - shown.length;
  return (
    <div className="text-xs text-muted-foreground">
      <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
        {shown.map((item) => (
          <li key={item} className="min-w-0 break-all font-mono">{item}</li>
        ))}
        {hidden > 0 && (
          <li>
            {isExpanded ? (
              t("andMore", { count: hidden })
            ) : (
              <button type="button" className="underline underline-offset-4 hover:text-foreground" onClick={() => setIsExpanded(true)}>
                {t("andMore", { count: hidden })}
              </button>
            )}
          </li>
        )}
      </ul>
    </div>
  );
}
