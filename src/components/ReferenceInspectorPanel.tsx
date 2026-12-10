import { fieldPath } from "@/lib/document/fields";
import { describeCardinality, primaryKeyColumn, referenceStatus, referenceTargets } from "@/lib/document/references";
import { embedFieldReference, setFieldReference, setReferenceLabel } from "@/lib/document/referenceActions";
import { type AppEdge, type AppNode } from "@/lib/types";
import { useStore } from "@/store/store";
import { AlertTriangle, Check, Edit, Layers, Link2, Unlink } from "lucide-react";
import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

/** Custom edge label of a reference, saved on blur or Enter. */
function ReferenceLabelInput({ tableId, columnId, label, disabled }: { tableId: string; columnId: string; label: string; disabled: boolean }) {
  const { t } = useTranslation("document");
  const [draft, setDraft] = useState(label);
  useEffect(() => setDraft(label), [label]);
  const commit = () => {
    if (draft.trim() !== label) setReferenceLabel({ tableId, columnId }, draft);
  };
  return (
    <div className="space-y-1">
      <Label htmlFor="reference-label" className="text-xs">{t("reference.label")}</Label>
      <Input
        id="reference-label"
        className="h-8 text-xs"
        value={draft}
        placeholder={t("reference.labelPlaceholder")}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setDraft(label);
        }}
      />
    </div>
  );
}

interface ReferenceInspectorPanelProps {
  /** A reference edge derived from a MongoDB field (`data.kind === "reference"`). */
  edge: AppEdge;
  nodes: AppNode[];
  isLocked: boolean;
}

/**
 * Inspector for a MongoDB reference. The reference is owned by the source
 * field, so this panel edits that field: its cardinality comes from the
 * field type and is shown, not chosen.
 */
export default function ReferenceInspectorPanel({ edge, nodes, isLocked }: ReferenceInspectorPanelProps) {
  const { t } = useTranslation("document");
  const setSelectedNodeId = useStore((state) => state.setSelectedNodeId);
  const setSelectedEdgeId = useStore((state) => state.setSelectedEdgeId);
  const requestTableFocus = useStore((state) => state.requestTableFocus);

  const source = nodes.find((n) => n.id === edge.source);
  const target = nodes.find((n) => n.id === edge.target);
  const fieldId = edge.data?.sourceColumns?.[0];
  const field = source?.data.columns.find((c) => c.id === fieldId);
  if (!source || !target || !field?.ref) return null;

  const sourcePath = fieldPath(source.data.columns, field.id);
  const targetPath = fieldPath(target.data.columns, field.ref.columnId);
  const status = referenceStatus(field.ref, nodes);
  const keyFields = referenceTargets([target]);
  const isDefaultTarget = primaryKeyColumn(target)?.id === field.ref.columnId;

  const editField = () => {
    setSelectedEdgeId(null);
    setSelectedNodeId(source.id);
    requestTableFocus(source.id);
  };

  return (
    <div className="space-y-4 p-1">
      <div className="flex items-start gap-2">
        <Link2 className="h-4 w-4 mt-0.5 text-primary shrink-0" />
        <p className="font-mono text-sm break-all">
          {source.data.label}.{sourcePath} → {target.data.label}.{targetPath}
        </p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t("reference.definedBy")}</dt>
        <dd>
          <Trans
            ns="document"
            i18nKey="reference.definedByField"
            values={{ path: sourcePath, type: field.type === "Array" ? `Array<${field.itemType ?? "?"}>` : field.type }}
            components={{ code: <span className="font-mono" /> }}
          />
        </dd>
        <dt className="text-muted-foreground">{t("reference.cardinality")}</dt>
        <dd>{describeCardinality(field, source.data.label, target.data.label)}</dd>
        <dt className="text-muted-foreground">{t("reference.status")}</dt>
        <dd className={status === "ok" ? "text-success dark:text-green-400" : "text-amber-600"}>
          {status === "ok" ? (
            <span className="inline-flex items-center gap-1"><Check className="h-3.5 w-3.5" /> {t("reference.targetExists")}</span>
          ) : (
            <span className="inline-flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" /> {t("reference.targetMissing")}</span>
          )}
        </dd>
      </dl>
      <div className="space-y-1">
        <Label className="text-xs">{t("reference.targetField")}</Label>
        <Select
          value={field.ref.columnId}
          onValueChange={(columnId) => setFieldReference({ tableId: source.id, columnId: field.id }, { tableId: target.id, columnId })}
          disabled={isLocked || keyFields.length <= 1}
        >
          <SelectTrigger className="h-8 font-mono text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {keyFields.map((key) => (
              <SelectItem key={key.columnId} value={key.columnId} className="font-mono text-xs">
                {key.columnPath}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!isDefaultTarget && (
          <p className="text-xs text-muted-foreground">{t("reference.uniqueTarget")}</p>
        )}
      </div>
      <ReferenceLabelInput tableId={source.id} columnId={field.id} label={field.ref.label ?? ""} disabled={isLocked} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={editField}>
          <Edit className="h-4 w-4 me-2" /> {t("reference.editField")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={isLocked || status !== "ok"}
          title={t("reference.convertToEmbeddedTitle", { path: sourcePath, name: target.data.label })}
          onClick={() => {
            if (embedFieldReference(source.id, field.id)) editField();
          }}
        >
          <Layers className="h-4 w-4 me-2" /> {t("reference.convertToEmbedded")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={isLocked}
          onClick={() => {
            setFieldReference({ tableId: source.id, columnId: field.id }, null);
            setSelectedEdgeId(null);
          }}
        >
          <Unlink className="h-4 w-4 me-2" /> {t("reference.remove")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("reference.footer")}
      </p>
    </div>
  );
}
