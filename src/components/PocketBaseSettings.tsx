import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { missingAuthFields } from "@/lib/pocketbase/collections";
import {
  type AppNode,
  type Column,
  type PocketBaseCollectionMeta,
  type PocketBaseCollectionType,
  type PocketBaseRules,
} from "@/lib/types";
import { useStore } from "@/store/store";
import { ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

// Type and rule names are PocketBase's own and stay in English; the hints are translated.
const COLLECTION_TYPES: { value: PocketBaseCollectionType; label: string; hintKey: `pocketbase.typeHint.${PocketBaseCollectionType}` }[] = [
  { value: "base", label: "Base", hintKey: "pocketbase.typeHint.base" },
  { value: "auth", label: "Auth", hintKey: "pocketbase.typeHint.auth" },
  { value: "view", label: "View", hintKey: "pocketbase.typeHint.view" },
];

const RULES: { key: keyof PocketBaseRules; label: string; types: readonly PocketBaseCollectionType[] }[] = [
  { key: "listRule", label: "List", types: ["base", "auth", "view"] },
  { key: "viewRule", label: "View", types: ["base", "auth", "view"] },
  { key: "createRule", label: "Create", types: ["base", "auth"] },
  { key: "updateRule", label: "Update", types: ["base", "auth"] },
  { key: "deleteRule", label: "Delete", types: ["base", "auth"] },
  { key: "authRule", label: "Auth", types: ["auth"] },
  { key: "manageRule", label: "Manage", types: ["auth"] },
];

// Product name and PocketBase filter / SQL examples: stay in English.
const POCKETBASE = "PocketBase";
const RULE_PLACEHOLDER = "@request.auth.id != ''";
const VIEW_QUERY_PLACEHOLDER = "SELECT id, title FROM posts";
const SELECT_VALUES_PLACEHOLDER = "draft, published";

const SUPERUSERS = "__superusers__";
const EVERYONE = "__everyone__";
const CUSTOM = "__custom__";

const metaOf = (node: AppNode): PocketBaseCollectionMeta => node.data.pocketbase ?? { type: "base", rules: {} };

/** One API rule: superusers only (null), everyone (""), or a filter expression. */
function RuleRow({
  label,
  value,
  onChange,
  isLocked,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  isLocked: boolean;
}) {
  const { t } = useTranslation("document");
  const mode = value == null ? SUPERUSERS : value === "" ? EVERYONE : CUSTOM;
  const [draft, setDraft] = useState(value ?? "");
  const [editing, setEditing] = useState(mode === CUSTOM);
  useEffect(() => {
    setDraft(value ?? "");
    setEditing(value != null && value !== "");
  }, [value]);
  const shownMode = editing ? CUSTOM : mode;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <Label className="text-xs text-muted-foreground w-14 shrink-0">{label}</Label>
        <Select
          value={shownMode}
          onValueChange={(next) => {
            if (next === SUPERUSERS) onChange(null);
            else if (next === EVERYONE) onChange("");
            else setEditing(true);
          }}
          disabled={isLocked}
        >
          <SelectTrigger className="h-8 text-xs" aria-label={t("pocketbase.ruleAria", { rule: label })}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SUPERUSERS}>{t("pocketbase.ruleMode.superusers")}</SelectItem>
            <SelectItem value={EVERYONE}>{t("pocketbase.ruleMode.everyone")}</SelectItem>
            <SelectItem value={CUSTOM}>{t("pocketbase.ruleMode.filter")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {shownMode === CUSTOM && (
        <Input
          className="h-8 font-mono text-xs"
          placeholder={RULE_PLACEHOLDER}
          aria-label={t("pocketbase.ruleFilterAria", { rule: label })}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft.trim()) onChange(draft.trim());
          }}
          disabled={isLocked}
        />
      )}
    </div>
  );
}

/** PocketBase: collection type, API rules and, for views, the query. */
export function PocketBaseCollectionSettings({ node, isLocked }: { node: AppNode; isLocked: boolean }) {
  const { t } = useTranslation("document");
  const meta = metaOf(node);
  const typeHint = COLLECTION_TYPES.find((type) => type.value === meta.type)?.hintKey;
  const [query, setQuery] = useState(meta.viewQuery ?? "");
  useEffect(() => setQuery(meta.viewQuery ?? ""), [meta.viewQuery]);

  const save = (patch: Partial<PocketBaseCollectionMeta>, columns?: Column[]) => {
    useStore.getState().updateNode({
      ...node,
      data: { ...node.data, ...(columns ? { columns } : {}), pocketbase: { ...meta, ...patch } },
    });
  };

  const setType = (type: PocketBaseCollectionType) => {
    // An auth collection needs its system fields; PocketBase adds them, so the diagram does too.
    const added = type === "auth" ? missingAuthFields(node.data.columns, `col_${Date.now()}`) : [];
    const [key, ...rest] = node.data.columns;
    save({ type }, added.length && key ? [key, ...added, ...rest] : undefined);
  };

  return (
    <div className="space-y-2 rounded-md border p-2">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="h-4 w-4" /> {POCKETBASE}
      </div>
      <div className="flex items-center gap-2">
        <Label className="text-xs text-muted-foreground w-14 shrink-0">{t("pocketbase.type")}</Label>
        <Select value={meta.type} onValueChange={(value) => setType(value as PocketBaseCollectionType)} disabled={isLocked || !!meta.system}>
          <SelectTrigger className="h-8 text-xs" aria-label={t("pocketbase.collectionType")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {COLLECTION_TYPES.map((type) => (
              <SelectItem key={type.value} value={type.value}>
                {type.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <p className="text-xs text-muted-foreground">{typeHint && t(typeHint)}</p>
      {meta.type === "view" && (
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground" htmlFor={`pb-view-${node.id}`}>
            {t("pocketbase.viewQuery")}
          </Label>
          <Textarea
            id={`pb-view-${node.id}`}
            className="font-mono text-xs"
            placeholder={VIEW_QUERY_PLACEHOLDER}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onBlur={() => {
              if (query !== (meta.viewQuery ?? "")) save({ viewQuery: query });
            }}
            disabled={isLocked}
          />
        </div>
      )}
      <div className="space-y-2 pt-1">
        <p className="text-xs font-medium">{t("pocketbase.apiRules")}</p>
        {RULES.filter((rule) => rule.types.includes(meta.type)).map((rule) => (
          <RuleRow
            key={rule.key}
            label={rule.label}
            value={meta.rules[rule.key]}
            onChange={(value) => save({ rules: { ...meta.rules, [rule.key]: value } })}
            isLocked={isLocked}
          />
        ))}
      </div>
      {meta.rawIndexes && meta.rawIndexes.length > 0 && (
        <div className="space-y-1 pt-1">
          <p className="text-xs font-medium">{t("pocketbase.otherIndexes")}</p>
          <p className="text-xs text-muted-foreground">{t("pocketbase.otherIndexesHint")}</p>
          {meta.rawIndexes.map((sql) => (
            <p key={sql} className="font-mono text-[11px] break-all text-muted-foreground">
              {sql}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

const numberOption = (value: unknown) => (typeof value === "number" ? String(value) : "");

/** PocketBase options of one field, shown in its "More options" popover. */
export function PocketBaseFieldOptions({
  column,
  onChange,
  isLocked,
}: {
  column: Column;
  onChange: (options: Record<string, unknown>) => void;
  isLocked: boolean;
}) {
  const { t } = useTranslation("document");
  const options = column.pocketbase?.options ?? {};
  const set = (key: string, value: unknown) => onChange({ ...options, [key]: value });
  const [values, setValues] = useState(Array.isArray(options.values) ? options.values.join(", ") : "");
  useEffect(() => setValues(Array.isArray(options.values) ? options.values.join(", ") : ""), [options.values]);
  const multi = ["relation", "select", "file"].includes(column.type);
  const id = column.id;

  return (
    <div className="space-y-3">
      {column.type === "select" && (
        <div className="space-y-1">
          <Label htmlFor={`pb-values-${id}`}>{t("pocketbase.field.values")}</Label>
          <Input
            id={`pb-values-${id}`}
            placeholder={SELECT_VALUES_PLACEHOLDER}
            value={values}
            onChange={(e) => setValues(e.target.value)}
            onBlur={() => set("values", values.split(",").map((v) => v.trim()).filter(Boolean))}
            disabled={isLocked}
          />
        </div>
      )}
      {multi && (
        <div className="space-y-1">
          <Label htmlFor={`pb-max-${id}`}>{t("pocketbase.field.maxSelections")}</Label>
          <Input
            id={`pb-max-${id}`}
            type="number"
            min={1}
            value={numberOption(options.maxSelect) || "1"}
            onChange={(e) => {
              const n = parseInt(e.target.value, 10);
              set("maxSelect", Number.isFinite(n) && n > 0 ? n : 1);
            }}
            disabled={isLocked}
          />
          <p className="text-xs text-muted-foreground">
            {column.type === "relation" ? t("pocketbase.field.maxSelectionsHintRelation") : t("pocketbase.field.maxSelectionsHint")}
          </p>
        </div>
      )}
      {column.type === "relation" && (
        <div className="flex items-center space-x-2 rtl:space-x-reverse">
          <Checkbox
            id={`pb-cascade-${id}`}
            checked={options.cascadeDelete === true}
            onCheckedChange={(checked) => set("cascadeDelete", !!checked)}
            disabled={isLocked}
          />
          <Label htmlFor={`pb-cascade-${id}`}>{t("pocketbase.field.cascadeDelete")}</Label>
        </div>
      )}
      {column.type === "autodate" && (
        <>
          <div className="flex items-center space-x-2 rtl:space-x-reverse">
            <Checkbox
              id={`pb-oncreate-${id}`}
              checked={options.onCreate !== false}
              onCheckedChange={(checked) => set("onCreate", !!checked)}
              disabled={isLocked}
            />
            <Label htmlFor={`pb-oncreate-${id}`}>{t("pocketbase.field.setOnCreate")}</Label>
          </div>
          <div className="flex items-center space-x-2 rtl:space-x-reverse">
            <Checkbox
              id={`pb-onupdate-${id}`}
              checked={options.onUpdate === true}
              onCheckedChange={(checked) => set("onUpdate", !!checked)}
              disabled={isLocked}
            />
            <Label htmlFor={`pb-onupdate-${id}`}>{t("pocketbase.field.setOnUpdate")}</Label>
          </div>
        </>
      )}
      <div className="flex items-center space-x-2 rtl:space-x-reverse">
        <Checkbox
          id={`pb-hidden-${id}`}
          checked={options.hidden === true}
          onCheckedChange={(checked) => set("hidden", !!checked)}
          disabled={isLocked}
        />
        <Label htmlFor={`pb-hidden-${id}`}>{t("pocketbase.field.hidden")}</Label>
      </div>
      <div className="flex items-center space-x-2 rtl:space-x-reverse">
        <Checkbox
          id={`pb-presentable-${id}`}
          checked={options.presentable === true}
          onCheckedChange={(checked) => set("presentable", !!checked)}
          disabled={isLocked}
        />
        <Label htmlFor={`pb-presentable-${id}`}>{t("pocketbase.field.presentable")}</Label>
      </div>
    </div>
  );
}
