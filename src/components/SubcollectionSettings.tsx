import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  addSubcollection,
  setCollectionGroup,
  setParentCollection,
  setParentDocParam,
} from "@/lib/document/subcollectionActions";
import { collectionPath, defaultDocParam, subcollectionDescendants } from "@/lib/document/subcollections";
import { type AppNode } from "@/lib/types";
import { useStore } from "@/store/store";
import { FolderTree, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

const ROOT = "__root__";

/**
 * Firestore: where a collection lives (root or under another collection's
 * documents), the name of the parent document's path parameter, and whether
 * it's queried as a collection group.
 */
export function SubcollectionSettings({
  node,
  allNodes,
  isLocked,
}: {
  node: AppNode;
  allNodes: readonly AppNode[];
  isLocked: boolean;
}) {
  const { t } = useTranslation("document");
  const live = useMemo(() => allNodes.filter((n) => n.type === "table" && !n.data.isDeleted), [allNodes]);
  const byId = useMemo(() => new Map(live.map((n) => [n.id, n])), [live]);
  const descendants = useMemo(() => subcollectionDescendants(allNodes, node.id), [allNodes, node.id]);
  const parentOptions = live.filter((n) => n.id !== node.id && !descendants.has(n.id));
  const parent = node.data.parentCollectionId ? byId.get(node.data.parentCollectionId) : undefined;
  const path = collectionPath(node, byId);
  const children = live.filter((n) => n.data.parentCollectionId === node.id);

  const [docParam, setDocParam] = useState(node.data.parentDocParam ?? "");
  useEffect(() => setDocParam(node.data.parentDocParam ?? ""), [node.data.parentDocParam]);

  return (
    <div className="space-y-2 rounded-md border p-2">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <FolderTree className="h-4 w-4" /> {t("subcollection.location")}
      </div>
      <p className="font-mono text-xs text-muted-foreground break-all" title={t("subcollection.path")}>
        {path}
      </p>
      <div className="flex items-center gap-2">
        <Label className="text-xs text-muted-foreground w-20 shrink-0">{t("subcollection.parent")}</Label>
        <Select
          value={parent ? parent.id : ROOT}
          onValueChange={(value) => setParentCollection(node.id, value === ROOT ? null : value)}
          disabled={isLocked}
        >
          <SelectTrigger className="h-8 text-xs" aria-label={t("subcollection.parentCollection")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ROOT}>{t("subcollection.root")}</SelectItem>
            {parentOptions.map((option) => (
              <SelectItem key={option.id} value={option.id} className="font-mono text-xs">
                {collectionPath(option, byId)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {parent && (
        <div className="flex items-center gap-2">
          <Label htmlFor={`doc-param-${node.id}`} className="text-xs text-muted-foreground w-20 shrink-0">
            {t("subcollection.pathParam")}
          </Label>
          <Input
            id={`doc-param-${node.id}`}
            value={docParam}
            placeholder={defaultDocParam(parent.data.label)}
            onChange={(e) => setDocParam(e.target.value)}
            onBlur={() => docParam.trim() && docParam !== node.data.parentDocParam && setParentDocParam(node.id, docParam)}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            className="h-8 font-mono text-xs"
            disabled={isLocked}
          />
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={`group-${node.id}`} className="text-xs text-muted-foreground">
          {t("subcollection.collectionGroup")}
        </Label>
        <Switch
          id={`group-${node.id}`}
          checked={!!node.data.isCollectionGroup}
          onCheckedChange={(checked) => setCollectionGroup(node.id, checked)}
          disabled={isLocked}
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {children.length === 0 ? t("subcollection.none") : t("subcollection.count", { count: children.length })}
        </span>
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          disabled={isLocked}
          onClick={() => {
            const id = addSubcollection(node.id);
            if (id) useStore.getState().setSelectedNodeId(id);
          }}
        >
          <Plus className="h-3.5 w-3.5 mr-1" /> {t("subcollection.add")}
        </Button>
      </div>
    </div>
  );
}
