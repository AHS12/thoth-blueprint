import { useWindowedList } from "@/hooks/use-windowed-list";
import { DbRelationship } from "@/lib/constants";
import { AppEdge, type AppNode } from "@/lib/types";
import { type StoreState, useStore } from "@/store/store";
import { ArrowLeft, GitCommitHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import EdgeInspectorPanel from "./EdgeInspectorPanel";
import ReferenceInspectorPanel from "./ReferenceInspectorPanel";
import { fieldPath } from "@/lib/document/fields";

const CARDINALITY: Record<string, string> = {
    [DbRelationship.ONE_TO_ONE]: "1 : 1",
    [DbRelationship.ONE_TO_MANY]: "1 : N",
    [DbRelationship.MANY_TO_ONE]: "N : 1",
    [DbRelationship.MANY_TO_MANY]: "N : N",
};
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ScrollArea } from "./ui/scroll-area";

interface RelationshipsTabProps {
    nodes: AppNode[];
    edges: AppEdge[];
    isLocked?: boolean;
    /** Plural noun for the list: "relationships" or "references". */
    noun?: string;
}

export default function RelationshipsTab({ nodes, edges, isLocked = false, noun = "relationships" }: RelationshipsTabProps) {
    const { t } = useTranslation("schema");
    const isReference = noun === "references";
    const selectedEdgeId = useStore((state) => state.selectedEdgeId);
    const [inspectingEdgeId, setInspectingEdgeId] = useState<string | null>(selectedEdgeId);
    const [relationshipFilter, setRelationshipFilter] = useState<string>("");

    const { setSelectedEdgeId, setSelectedNodeId } = useStore(
        useShallow((state: StoreState) => ({
            setSelectedEdgeId: state.setSelectedEdgeId,
            setSelectedNodeId: state.setSelectedNodeId,

        }))
    );

    // Create Maps for O(1) lookups
    const nodesMap = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
    const edgesMap = useMemo(() => new Map(edges.map(edge => [edge.id, edge])), [edges]);

    useEffect(() => {
        if (selectedEdgeId && edges.some((edge) => edge.id === selectedEdgeId)) {
            setInspectingEdgeId(selectedEdgeId)
        }
    }, [edges, selectedEdgeId])

    const filteredRels = useMemo(() => {
        if (!relationshipFilter) return edges;
        const filter = relationshipFilter.toLowerCase();
        return edges.filter((edge) => {
            const sourceNode = nodesMap.get(edge.source);
            const targetNode = nodesMap.get(edge.target);
            if (!sourceNode || !targetNode) return false;

            const sourceName = sourceNode.data.label.toLowerCase();
            const targetName = targetNode.data.label.toLowerCase();
            const relationshipLabel = `${sourceName} to ${targetName}`;
            const relationshipType = edge.data?.relationship || "";

            return (
                relationshipLabel.includes(filter) || relationshipType.includes(filter)
            );
        });
    }, [edges, nodesMap, relationshipFilter]);

    // Mount only the rows near the visible part of the list.
    const keyAt = useCallback((index: number) => filteredRels[index]?.id ?? "", [filteredRels]);
    const windowed = useWindowedList({ count: filteredRels.length, keyAt, estimateSize: 52, gap: 8 });

    const inspectingEdge = edgesMap.get(inspectingEdgeId || "");

    /** "one-to-many", for the row's tooltip. */
    const cardinalityName = (value: string) => {
        switch (value) {
            case DbRelationship.ONE_TO_ONE: return t("cardinalityInline.oneToOne");
            case DbRelationship.ONE_TO_MANY: return t("cardinalityInline.oneToMany");
            case DbRelationship.MANY_TO_ONE: return t("cardinalityInline.manyToOne");
            case DbRelationship.MANY_TO_MANY: return t("cardinalityInline.manyToMany");
            default: return value;
        }
    };

    const handleRelSelect = (id:string) => {
        setInspectingEdgeId(id);
        setSelectedEdgeId(id);
        setSelectedNodeId(null);
    }

    if (inspectingEdge) {
        return (
            <div className="flex flex-col h-full p-4">
                <Button
                    variant="ghost"
                    onClick={() => setInspectingEdgeId(null)}
                    className="mb-2 self-start"
                >
                    <ArrowLeft className="rtl:-scale-x-100 h-4 w-4 me-2" /> {t("relationships.backToList")}
                </Button>
                <div className="flex-1 overflow-hidden">
                    <ScrollArea className="h-full">
                        {inspectingEdge.data?.kind === "reference" ? (
                            <ReferenceInspectorPanel edge={inspectingEdge} nodes={nodes} isLocked={isLocked} />
                        ) : (
                            <EdgeInspectorPanel
                                edge={inspectingEdge}
                                nodes={nodes}
                            />
                        )}
                    </ScrollArea>
                </div>
            </div>
        );
    }

    return (
        <div className="flex flex-col h-full">
            {/* Filter */}
            <div className="px-4 mt-1 pb-2 flex-shrink-0">
                <div className="relative">
                    <Input
                        placeholder={isReference ? t("relationships.filterPlaceholder.reference") : t("relationships.filterPlaceholder.relationship")}
                        value={relationshipFilter}
                        onChange={(e) => setRelationshipFilter(e.target.value)}
                        className="pe-8"
                    />
                    {relationshipFilter && (
                        <Button
                            variant="ghost"
                            size="icon"
                            className="absolute end-1 top-1/2 -translate-y-1/2 h-6 w-6"
                            onClick={() => setRelationshipFilter("")}
                            aria-label={t("list.clearFilter")}
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    )}
                </div>
            </div>

            {/* Content */}
            <div className="flex-1 px-4 overflow-hidden">
                <ScrollArea className="h-full">
                    <div
                        className="space-y-2"
                        ref={windowed.containerRef}
                        style={{ paddingTop: windowed.paddingTop, paddingBottom: windowed.paddingBottom }}
                    >
                        {filteredRels.length > 0 ? (
                            filteredRels.slice(windowed.start, windowed.end).map((edge) => {
                                const sourceNode = nodesMap.get(edge.source);
                                const targetNode = nodesMap.get(edge.target);
                                // users.id → orders.user_id, with the cardinality as a badge.
                                const end = (node: AppNode | undefined, ids: string[] | undefined, handle: string | null | undefined) => {
                                    if (!node) return "?";
                                    const columnIds = ids?.length ? ids : handle ? [handle.replace(/-(left|right)-(source|target)$/, "")] : [];
                                    const names = columnIds
                                        .map((id) => (node.data.columns.some((c) => c.id === id) ? fieldPath(node.data.columns, id) : ""))
                                        .filter(Boolean);
                                    return names.length ? `${node.data.label}.${names.length > 1 ? `(${names.join(", ")})` : names[0]}` : node.data.label;
                                };
                                const from = end(sourceNode, edge.data?.sourceColumns, edge.sourceHandle);
                                const to = end(targetNode, edge.data?.targetColumns, edge.targetHandle);
                                const relationship = edge.data?.relationship ?? DbRelationship.ONE_TO_MANY;
                                return (
                                    <Button
                                        key={edge.id}
                                        data-row-key={edge.id}
                                        variant="ghost"
                                        className="w-full justify-start h-auto py-2 whitespace-normal"
                                        onClick={() => handleRelSelect(edge.id)}
                                        title={t("relationships.rowTitle", { from, to, cardinality: cardinalityName(relationship) })}
                                    >
                                        <GitCommitHorizontal className="h-4 w-4 me-2 flex-shrink-0" />
                                        <div className="min-w-0 flex-1 text-start text-sm">
                                            <p className="truncate font-mono text-xs font-semibold" dir="ltr">{from}</p>
                                            <p className="truncate font-mono text-xs text-muted-foreground" dir="ltr">→ {to}</p>
                                        </div>
                                        <span className="ms-2 shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                            {CARDINALITY[relationship] ?? relationship}
                                        </span>
                                    </Button>
                                );
                            })
                        ) : (
                            <div className="text-center py-10">
                                {relationshipFilter ? (
                                    <>
                                        <p className="text-sm text-muted-foreground">
                                            {isReference ? t("relationships.noMatch.reference") : t("relationships.noMatch.relationship")}
                                        </p>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="mt-4"
                                            onClick={() => setRelationshipFilter("")}
                                        >
                                            <X className="h-4 w-4 me-2" />
                                            {t("list.clearFilterButton")}
                                        </Button>
                                    </>
                                ) : (
                                    <p className="text-sm text-muted-foreground">
                                        {isReference ? t("relationships.empty.reference") : t("relationships.empty.relationship")}
                                    </p>
                                )}
                            </div>
                        )}
                    </div>
                </ScrollArea>
            </div>
        </div>
    );
}