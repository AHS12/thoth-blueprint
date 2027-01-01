import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { DbRelationship, relationshipTypes } from "@/lib/constants";
import { hasRoute, withoutRoute } from "@/lib/edgeBends";
import { type AppEdge, type AppNode } from "@/lib/types";
import { useStore, type StoreState } from "@/store/store";
import { Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Separator } from "./ui/separator";

interface EdgeInspectorPanelProps {
    edge: AppEdge;
    nodes: AppNode[];
}

export default function EdgeInspectorPanel({ edge, nodes }: EdgeInspectorPanelProps) {
    const { t } = useTranslation(["schema", "common"]);
    const { updateEdge, deleteEdge, diagramsMap } = useStore(
        useShallow((state: StoreState) => ({
            updateEdge: state.updateEdge,
            deleteEdge: state.deleteEdge,
            diagramsMap: state.diagramsMap,
        }))
    );

    const selectedDiagramId = useStore((state) => state.selectedDiagramId);
    const diagram = diagramsMap.get(selectedDiagramId || 0);

    const isLocked = diagram?.data.isLocked ?? false;

    // Create Maps for O(1) lookups
    const nodesMap = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);

    const [relationshipType, setRelationshipType] = useState(edge.data?.relationship || DbRelationship.ONE_TO_MANY);
    const [labelDraft, setLabelDraft] = useState(edge.data?.label ?? "");

    useEffect(() => {
        if (edge) {
            setRelationshipType(edge.data?.relationship || DbRelationship.ONE_TO_MANY);
            setLabelDraft(edge.data?.label ?? "");
        }
    }, [edge]);

    if (!edge) return null;

    const sourceNode = nodesMap.get(edge.source);
    const targetNode = nodesMap.get(edge.target);

    const getColumnIdFromHandle = (handleId: string | null | undefined): string | null => {
        if (!handleId) return null;
        const parts = handleId.split('-');
        return parts.length >= 3 ? parts.slice(0, -2).join('-') : handleId;
    };

    const sourceColumnId = getColumnIdFromHandle(edge.sourceHandle);
    const targetColumnId = getColumnIdFromHandle(edge.targetHandle);

    // Create column maps for efficient lookups
    const sourceColumnsMap = sourceNode
        ? new Map(sourceNode.data.columns.map(col => [col.id, col]))
        : new Map();

    const targetColumnsMap = targetNode
        ? new Map(targetNode.data.columns.map(col => [col.id, col]))
        : new Map();

    const sourceColumn = sourceColumnId ? sourceColumnsMap.get(sourceColumnId) : undefined;
    const targetColumn = targetColumnId ? targetColumnsMap.get(targetColumnId) : undefined;

    const cardinalityLabel = (value: string, fallback: string) => {
        switch (value) {
            case DbRelationship.ONE_TO_ONE: return t("cardinality.oneToOne");
            case DbRelationship.ONE_TO_MANY: return t("cardinality.oneToMany");
            case DbRelationship.MANY_TO_ONE: return t("cardinality.manyToOne");
            case DbRelationship.MANY_TO_MANY: return t("cardinality.manyToMany");
            default: return fallback;
        }
    };
    const sourceName = `${sourceNode?.data.label ?? ""}.${sourceColumn?.name ?? ""}`;
    const targetName = `${targetNode?.data.label ?? ""}.${targetColumn?.name ?? ""}`;

    const handleTypeChange = (value: string) => {
        setRelationshipType(value);
        const newEdge: AppEdge = {
            ...edge,
            data: { ...edge.data, relationship: value },
        };
        updateEdge(newEdge);
    };

    const commitLabel = () => {
        const label = labelDraft.trim();
        if (label === (edge.data?.label ?? "")) return;
        const { label: _previous, ...restData } = edge.data || { relationship: relationshipType };
        updateEdge({
            ...edge,
            data: {
                ...restData,
                relationship: edge.data?.relationship || DbRelationship.ONE_TO_MANY,
                ...(label ? { label } : {}),
            },
        });
    };

    return (
        <div className="h-full w-full">
            <h3 className="text-lg font-semibold mb-4">{t("edgeInspector.title")}</h3>
            <Separator />
            <div className="my-4 space-y-2 text-sm">
                <p><strong>{t("edgeInspector.from")}</strong> {sourceName}</p>
                <p><strong>{t("edgeInspector.to")}</strong> {targetName}</p>
            </div>
            <Separator />
            <div className="my-4">
                <Label>{t("edgeInspector.relationshipType")}</Label>
                <Select value={relationshipType} onValueChange={handleTypeChange} disabled={isLocked}>
                    <SelectTrigger className="mt-1">
                        <SelectValue placeholder={t("edgeInspector.selectType")} />
                    </SelectTrigger>
                    <SelectContent>
                        {relationshipTypes.map(type => (
                            <SelectItem key={type.value} value={type.value}>{cardinalityLabel(type.value, type.label)}</SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
            <div className="my-4">
                <Label htmlFor="edge-label">{t("edgeInspector.label")}</Label>
                <Input
                    id="edge-label"
                    className="mt-1"
                    value={labelDraft}
                    placeholder={t("edgeInspector.labelPlaceholder")}
                    disabled={isLocked}
                    onChange={(event) => setLabelDraft(event.target.value)}
                    onBlur={commitLabel}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur();
                        if (event.key === "Escape") setLabelDraft(edge.data?.label ?? "");
                    }}
                />
                <p className="text-xs text-muted-foreground mt-1">
                    {t("edgeInspector.labelHelp")}
                </p>
            </div>
            <div className="my-4">
                <Label>{t("edgeInspector.manualAdjustment")}</Label>
                <Button
                    variant="outline"
                    size="sm"
                    className="w-full mt-2"
                    onClick={() => {
                        updateEdge({
                            ...edge,
                            data: {
                                ...withoutRoute(edge.data ?? { relationship: DbRelationship.ONE_TO_MANY }),
                                relationship: edge.data?.relationship || DbRelationship.ONE_TO_MANY
                            }
                        });
                    }}
                    disabled={isLocked || !hasRoute(edge.data)}
                >
                    {t("edgeInspector.resetPosition")}
                </Button>
            </div>
            <Separator />
            <div className="mt-6">
                <AlertDialog>
                    <AlertDialogTrigger asChild disabled={isLocked}>
                        <Button variant="destructive" className="w-full" disabled={isLocked}>
                            <Trash2 className="h-4 w-4 me-2" /> {t("edgeInspector.delete")}
                        </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>{t("edgeInspector.deleteConfirm.title")}</AlertDialogTitle>
                            <AlertDialogDescription>
                                {t("edgeInspector.deleteConfirm.description", { source: sourceName, target: targetName })}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>{t("common:actions.cancel")}</AlertDialogCancel>
                            <AlertDialogAction onClick={() => deleteEdge(edge.id)}>{t("common:actions.delete")}</AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </div>
        </div>
    );
}