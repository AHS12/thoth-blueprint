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

const COLLECTION_TYPES: { value: PocketBaseCollectionType; label: string; hint: string }[] = [
  { value: "base", label: "Base", hint: "Records with any fields" },
  { value: "auth", label: "Auth", hint: "Users who sign in: email, password and verification fields" },
  { value: "view", label: "View", hint: "Read-only results of a SELECT query" },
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
          <SelectTrigger className="h-8 text-xs" aria-label={`${label} rule`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SUPERUSERS}>Superusers only</SelectItem>
            <SelectItem value={EVERYONE}>Everyone</SelectItem>
            <SelectItem value={CUSTOM}>Filter rule</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {shownMode === CUSTOM && (
        <Input
          className="h-8 font-mono text-xs"
          placeholder="@request.auth.id != ''"
          aria-label={`${label} rule filter`}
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
  const meta = metaOf(node);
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
        <ShieldCheck className="h-4 w-4" /> PocketBase
      </div>
      <div className="flex items-center gap-2">
        <Label className="text-xs text-muted-foreground w-14 shrink-0">Type</Label>
        <Select value={meta.type} onValueChange={(value) => setType(value as PocketBaseCollectionType)} disabled={isLocked || !!meta.system}>
          <SelectTrigger className="h-8 text-xs" aria-label="Collection type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {COLLECTION_TYPES.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <p className="text-xs text-muted-foreground">{COLLECTION_TYPES.find((t) => t.value === meta.type)?.hint}</p>
      {meta.type === "view" && (
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground" htmlFor={`pb-view-${node.id}`}>
            View query
          </Label>
          <Textarea
            id={`pb-view-${node.id}`}
            className="font-mono text-xs"
            placeholder="SELECT id, title FROM posts"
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
        <p className="text-xs font-medium">API rules</p>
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
          <p className="text-xs font-medium">Other indexes</p>
          <p className="text-xs text-muted-foreground">Written back unchanged on export.</p>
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
          <Label htmlFor={`pb-values-${id}`}>Values</Label>
          <Input
            id={`pb-values-${id}`}
            placeholder="draft, published"
            value={values}
            onChange={(e) => setValues(e.target.value)}
            onBlur={() => set("values", values.split(",").map((v) => v.trim()).filter(Boolean))}
            disabled={isLocked}
          />
        </div>
      )}
      {multi && (
        <div className="space-y-1">
          <Label htmlFor={`pb-max-${id}`}>Max selections</Label>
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
          <p className="text-xs text-muted-foreground">More than 1 stores a list{column.type === "relation" ? " (many-to-many)" : ""}.</p>
        </div>
      )}
      {column.type === "relation" && (
        <div className="flex items-center space-x-2">
          <Checkbox
            id={`pb-cascade-${id}`}
            checked={options.cascadeDelete === true}
            onCheckedChange={(checked) => set("cascadeDelete", !!checked)}
            disabled={isLocked}
          />
          <Label htmlFor={`pb-cascade-${id}`}>Cascade delete</Label>
        </div>
      )}
      {column.type === "autodate" && (
        <>
          <div className="flex items-center space-x-2">
            <Checkbox
              id={`pb-oncreate-${id}`}
              checked={options.onCreate !== false}
              onCheckedChange={(checked) => set("onCreate", !!checked)}
              disabled={isLocked}
            />
            <Label htmlFor={`pb-oncreate-${id}`}>Set on create</Label>
          </div>
          <div className="flex items-center space-x-2">
            <Checkbox
              id={`pb-onupdate-${id}`}
              checked={options.onUpdate === true}
              onCheckedChange={(checked) => set("onUpdate", !!checked)}
              disabled={isLocked}
            />
            <Label htmlFor={`pb-onupdate-${id}`}>Set on update</Label>
          </div>
        </>
      )}
      <div className="flex items-center space-x-2">
        <Checkbox
          id={`pb-hidden-${id}`}
          checked={options.hidden === true}
          onCheckedChange={(checked) => set("hidden", !!checked)}
          disabled={isLocked}
        />
        <Label htmlFor={`pb-hidden-${id}`}>Hidden from the API</Label>
      </div>
      <div className="flex items-center space-x-2">
        <Checkbox
          id={`pb-presentable-${id}`}
          checked={options.presentable === true}
          onCheckedChange={(checked) => set("presentable", !!checked)}
          disabled={isLocked}
        />
        <Label htmlFor={`pb-presentable-${id}`}>Presentable</Label>
      </div>
    </div>
  );
}
