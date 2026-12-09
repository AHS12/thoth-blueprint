import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { type AppNode, type RlsPolicy } from "@/lib/types";
import { uuid } from "@/lib/utils";
import { useStore } from "@/store/store";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

const COMMANDS: RlsPolicy["command"][] = ["ALL", "SELECT", "INSERT", "UPDATE", "DELETE"];

/** A text input that saves when it loses focus, so typing doesn't write on every key. */
function DraftInput({
  value,
  onCommit,
  multiline,
  ...props
}: {
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
  id?: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  return multiline ? (
    <Textarea {...props} rows={2} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} />
  ) : (
    <Input {...props} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} />
  );
}

function PolicyEditor({
  policy,
  onChange,
  onDelete,
  isLocked,
}: {
  policy: RlsPolicy;
  onChange: (policy: RlsPolicy) => void;
  onDelete: () => void;
  isLocked: boolean;
}) {
  const showUsing = policy.command !== "INSERT";
  const showCheck = policy.command === "ALL" || policy.command === "INSERT" || policy.command === "UPDATE";
  return (
    <div className="space-y-2 rounded-md border p-2">
      <div className="flex items-center gap-2">
        <DraftInput
          className="h-8 text-xs"
          aria-label="Policy name"
          value={policy.name}
          onCommit={(name) => onChange({ ...policy, name: name.trim() || policy.name })}
          disabled={isLocked}
        />
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={onDelete} disabled={isLocked} aria-label={`Delete policy ${policy.name}`}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <Select value={policy.command} onValueChange={(value) => onChange({ ...policy, command: value as RlsPolicy["command"] })} disabled={isLocked}>
          <SelectTrigger className="h-8 w-28 text-xs" aria-label="Command">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {COMMANDS.map((c) => (
              <SelectItem key={c} value={c}>
                {c === "ALL" ? "All" : c.charAt(0) + c.slice(1).toLowerCase()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DraftInput
          className="h-8 text-xs font-mono"
          aria-label="Roles"
          placeholder="public"
          value={policy.roles.join(", ")}
          onCommit={(text) => onChange({ ...policy, roles: text.split(",").map((r) => r.trim()).filter(Boolean) })}
          disabled={isLocked}
        />
      </div>
      {showUsing && (
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Using (rows it can see)</Label>
          <DraftInput
            multiline
            className="font-mono text-xs"
            aria-label="Using expression"
            placeholder="(select auth.uid()) = user_id"
            value={policy.using ?? ""}
            onCommit={(using) => onChange({ ...policy, using })}
            disabled={isLocked}
          />
        </div>
      )}
      {showCheck && (
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">With check (rows it can write)</Label>
          <DraftInput
            multiline
            className="font-mono text-xs"
            aria-label="With check expression"
            placeholder="(select auth.uid()) = user_id"
            value={policy.withCheck ?? ""}
            onCommit={(withCheck) => onChange({ ...policy, withCheck })}
            disabled={isLocked}
          />
        </div>
      )}
      <div className="flex items-center space-x-2">
        <Checkbox
          id={`restrictive-${policy.id}`}
          checked={!!policy.restrictive}
          onCheckedChange={(checked) => onChange({ ...policy, restrictive: !!checked })}
          disabled={isLocked}
        />
        <Label htmlFor={`restrictive-${policy.id}`} className="text-xs">
          Restrictive (must also pass, with the other policies)
        </Label>
      </div>
    </div>
  );
}

/** PostgreSQL row level security: on/off and the table's policies. */
export function RlsPolicySettings({ node, isLocked }: { node: AppNode; isLocked: boolean }) {
  const policies = node.data.policies ?? [];
  const save = (patch: Partial<AppNode["data"]>) => useStore.getState().updateNode({ ...node, data: { ...node.data, ...patch } });
  const setPolicies = (next: RlsPolicy[]) => save({ policies: next });
  const ownerColumn = node.data.columns.find((c) => /^(user_id|owner_id|author_id|created_by)$/i.test(c.name))?.name ?? "user_id";

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={`rls-${node.id}`} className="text-sm">
          Row level security
        </Label>
        <Switch id={`rls-${node.id}`} checked={!!node.data.rlsEnabled} onCheckedChange={(checked) => save({ rlsEnabled: checked })} disabled={isLocked} />
      </div>
      <p className="text-xs text-muted-foreground">
        {node.data.rlsEnabled
          ? policies.length
            ? "Only rows a policy allows can be read or written through the API."
            : "On with no policies: nobody can read or write rows through the API."
          : "Off: anyone with API access can read and write every row."}
      </p>
      {policies.map((policy) => (
        <PolicyEditor
          key={policy.id}
          policy={policy}
          isLocked={isLocked}
          onChange={(next) => setPolicies(policies.map((p) => (p.id === policy.id ? next : p)))}
          onDelete={() => setPolicies(policies.filter((p) => p.id !== policy.id))}
        />
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full"
        disabled={isLocked}
        onClick={() =>
          setPolicies([
            ...policies,
            {
              id: uuid(),
              name: `Users manage their own ${node.data.label}`,
              command: "ALL",
              roles: ["authenticated"],
              using: `(select auth.uid()) = ${ownerColumn}`,
              withCheck: `(select auth.uid()) = ${ownerColumn}`,
            },
          ])
        }
      >
        <Plus className="h-4 w-4 mr-1" /> Add policy
      </Button>
    </div>
  );
}
