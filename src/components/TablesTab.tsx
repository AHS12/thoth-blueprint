import {
    Accordion,
    AccordionContent,
    AccordionItem,
    AccordionTrigger,
} from "@/components/ui/accordion";
import { type AppNode } from "@/lib/types";
import { useWindowedList } from "@/hooks/use-windowed-list";
import { useStore, type StoreState } from "@/store/store";
import { showError } from "@/utils/toast";
import {
    closestCenter,
    DndContext,
    PointerSensor,
    useSensor,
    useSensors,
    type DragEndEvent,
} from "@dnd-kit/core";
import {
    arrayMove,
    SortableContext,
    useSortable,
    verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CornerDownRight, GripVertical, X } from "lucide-react";
import { subcollectionTreeOrder } from "@/lib/document/subcollections";
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import TableAccordionContent from "./TableAccordionContent";
import { TableTitle } from "./TableTitle";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ScrollArea } from "./ui/scroll-area";

interface TablesTabProps {
    nodes: AppNode[];
    isLocked: boolean;
    /** Plural noun for the list: "tables" or "collections". */
    entityNoun?: string;
    /** Firestore: list subcollections under their parent. */
    subcollections?: boolean;
    focusIndexTarget?: {
        tableId: string;
        indexId?: string;
    } | null;
    onFocusIndexHandled?: () => void;
}

/**
 * The open table's editor is by far the most expensive thing in the list.
 * The list re-renders on every frame of an accordion animation (row heights
 * change), so skip the editor unless its own table or focus target changed.
 * The callbacks are ignored on purpose: they only close over the same table.
 */
const MemoTableAccordionContent = React.memo(
    TableAccordionContent,
    (prev, next) => prev.node === next.node && prev.focusIndexId === next.focusIndexId
);

/** Length of the accordion open/close animation, plus a little slack. */
const ACCORDION_SETTLE_MS = 240;

function SortableAccordionItem({
    node,
    children,
}: {
    node: AppNode;
    children: (
        attributes: Record<string, unknown>,
        listeners: Record<string, unknown>
    ) => React.ReactNode;
}) {
    const { attributes, listeners, setNodeRef, transform, transition } =
        useSortable({ id: node.id });
    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
    };

    return (
        // data-row-key lets the windowed list measure this row's height.
        <div ref={setNodeRef} style={style} data-row-key={node.id}>
            {children(
                attributes as unknown as Record<string, unknown>,
                listeners || {}
            )}
        </div>
    );
}

function TablesTab({
    nodes: initialNodes,
    isLocked,
    entityNoun = "tables",
    subcollections = false,
    focusIndexTarget,
    onFocusIndexHandled,
}: TablesTabProps) {
    // Opening a table's editor is the most expensive render in the sidebar. Deferred, React
    // renders it at low priority and pauses for input, so a click on the canvas followed by a
    // drag doesn't stutter while the sidebar catches up (noticeable with thousands of tables).
    const selectedNodeId = useDeferredValue(useStore((state) => state.selectedNodeId));
    const { t } = useTranslation(["schema", "common"]);
    const isCollection = entityNoun === "collections";

      const {
        setSelectedNodeId,
        setSelectedEdgeId,
      } = useStore(
        useShallow((state: StoreState) => ({
          setSelectedNodeId: state.setSelectedNodeId,
          setSelectedEdgeId: state.setSelectedEdgeId,
        }))
      );

    const { updateNode, batchUpdateNodes } = useStore(
        useShallow((state: StoreState) => ({
            updateNode: state.updateNode,
            batchUpdateNodes: state.batchUpdateNodes,
        }))
    );

    // Reordering writes the new order to the store, which hands the list straight back.
    const nodes = initialNodes;
    const [editingTableName, setEditingTableName] = useState<string | null>(null);
    const [tableName, setTableName] = useState("");
    const [tableFilter, setTableFilter] = useState<string>("");
    /** Set by Escape so the blur that follows doesn't save the rename. */
    const cancelRenameRef = useRef(false);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
    );

    // Firestore: subcollections are listed under their parent, indented.
    const tree = useMemo(() => (subcollections ? subcollectionTreeOrder(nodes) : null), [nodes, subcollections]);

    const filteredTables = useMemo(() => {
        const ordered = tree ? tree.order : nodes;
        if (!tableFilter) return ordered;
        return ordered.filter((node) =>
            node.data.label.toLowerCase().includes(tableFilter.toLowerCase())
        );
    }, [nodes, tree, tableFilter]);

    // Only the rows near the visible part of the list are mounted, so a
    // diagram with thousands of tables costs the same as one with a few dozen.
    const sortableIds = useMemo(() => filteredTables.map((n) => n.id), [filteredTables]);
    const keyAt = useCallback((index: number) => sortableIds[index] ?? "", [sortableIds]);
    const windowed = useWindowedList({
        count: filteredTables.length,
        keyAt,
        estimateSize: 50,
        gap: 4,
        expandedKey: selectedNodeId,
    });
    // Latest window state for the selection effect, which must not re-run on every measurement.
    const windowedRef = useRef(windowed);
    windowedRef.current = windowed;

    useEffect(() => {
        if (!selectedNodeId) return;
        const index = sortableIds.indexOf(selectedNodeId);
        if (index < 0) return;
        const { start, end } = windowedRef.current;
        // A row that is already mounted sits near the one that is closing, so its
        // position keeps moving until that animation ends; scrolling earlier would
        // jump to where it used to be. A far-away row has to be scrolled to first
        // so that it gets mounted at all.
        const isMounted = index >= start && index < end;
        const scroll = () => windowedRef.current.scrollToIndex(index);
        const first = setTimeout(scroll, isMounted ? ACCORDION_SETTLE_MS : 20);
        // After a long jump, rows around the target get measured for the first
        // time; check once more when things have settled (a no-op if in view).
        const second = isMounted ? undefined : setTimeout(scroll, 20 + ACCORDION_SETTLE_MS);
        return () => {
            clearTimeout(first);
            clearTimeout(second);
        };
        // Re-run only when the selection changes.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedNodeId]);

    const handleStartEdit = (node: AppNode) => {
        setEditingTableName(node.id);
        setTableName(node.data.label);
    };

    const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setTableName(e.target.value);
    };

    const handleNameSave = (node: AppNode) => {
        const trimmedTableName = tableName.trim();

        if (!trimmedTableName) {
            showError(t("tables.nameEmpty"));
            setTableName(node.data.label);
            setEditingTableName(null);
            return;
        }

        const otherTableNames = nodes
            .filter(n => n.id !== node.id)
            .map(n => n.data.label);

        if (otherTableNames.includes(trimmedTableName)) {
            showError(t("tables.nameTaken"));
            setTableName(node.data.label);
            setEditingTableName(null);
            return;
        }

        updateNode({ ...node, data: { ...node.data, label: trimmedTableName } });
        setEditingTableName(null);
    };

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;
        if (over && active.id !== over.id) {
            const oldIndex = nodes.findIndex((n) => n.id === active.id);
            const newIndex = nodes.findIndex((n) => n.id === over.id);

            const reorderedNodes = arrayMove(nodes, oldIndex, newIndex);

            const nodesToUpdate = reorderedNodes.map((node, index) => ({
                ...node,
                data: {
                    ...node.data,
                    order: index,
                },
            }));

            batchUpdateNodes(nodesToUpdate);
        }
    };

    const handleSetSelectedNodeId = (id:string) => {
        setSelectedNodeId(id);
        setSelectedEdgeId(null);
    }

    return (
        <div className="flex flex-col h-full">
            {/* Filter */}
            <div className="px-4 mt-1 pb-2 flex-shrink-0">
                <div className="relative">
                    <Input
                        placeholder={isCollection ? t("tables.filterPlaceholder.collection") : t("tables.filterPlaceholder.table")}
                        value={tableFilter}
                        onChange={(e) => setTableFilter(e.target.value)}
                        className="pr-8"
                    />
                    {tableFilter && (
                        <Button
                            variant="ghost"
                            size="icon"
                            className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6"
                            onClick={() => setTableFilter("")}
                            aria-label={t("list.clearFilter")}
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    )}
                </div>
            </div>

            {/* Content */}
            <div className="flex-1 pl-4 overflow-hidden">
                {/* Radix wraps the content in a display:table box that grows with its
                    widest child; force it to block so long table names truncate
                    instead of stretching every row past the sidebar. */}
                <ScrollArea className="h-full [&_[data-radix-scroll-area-viewport]>div]:!block">
                    <div className="pr-4 min-w-0">
                        {filteredTables.length > 0 ? (
                            <DndContext
                                sensors={sensors}
                                collisionDetection={closestCenter}
                                onDragEnd={handleDragEnd}
                            >
                                <SortableContext
                                    items={sortableIds}
                                    strategy={verticalListSortingStrategy}
                                >
                                    <Accordion
                                        type="single"
                                        collapsible
                                        value={selectedNodeId ?? ""}
                                        onValueChange={(value) => handleSetSelectedNodeId(value)}
                                        className="w-full space-y-1"
                                        ref={windowed.containerRef}
                                        style={{ paddingTop: windowed.paddingTop, paddingBottom: windowed.paddingBottom }}
                                    >
                                        {filteredTables.slice(windowed.start, windowed.end).map((node) => (
                                            <SortableAccordionItem
                                                key={node.id}
                                                node={node}
                                            >
                                                {(attributes, listeners) => (
                                                    <AccordionItem
                                                        value={node.id}
                                                        className="border rounded-md data-[state=open]:bg-accent/50"
                                                    >
                                                        <AccordionTrigger className="px-2 group hover:no-underline min-w-0">
                                                            <div className="flex items-center gap-2 w-full min-w-0">
                                                                <div
                                                                    {...attributes}
                                                                    {...(isLocked ? {} : listeners)}
                                                                    className={
                                                                        isLocked
                                                                            ? "cursor-not-allowed p-1 -ml-1"
                                                                            : "cursor-grab p-1 -ml-1"
                                                                    }
                                                                >
                                                                    <GripVertical className="h-4 w-4 text-muted-foreground" />
                                                                </div>
                                                                {(tree?.depth.get(node.id) ?? 0) > 0 && (
                                                                    <CornerDownRight
                                                                        className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                                                                        style={{ marginLeft: ((tree?.depth.get(node.id) ?? 1) - 1) * 12 }}
                                                                        aria-label={t("tables.subcollection")}
                                                                    />
                                                                )}
                                                                <div
                                                                    className="w-2 h-2 rounded-full flex-shrink-0"
                                                                    style={{ backgroundColor: node.data.color }}
                                                                />
                                                                {editingTableName === node.id ? (
                                                                    <Input
                                                                        value={tableName}
                                                                        onChange={handleNameChange}
                                                                        onBlur={() => {
                                                                            if (cancelRenameRef.current) {
                                                                                cancelRenameRef.current = false;
                                                                                return;
                                                                            }
                                                                            handleNameSave(node);
                                                                        }}
                                                                        onKeyDown={(e) => {
                                                                            e.stopPropagation();
                                                                            if (e.key === "Enter") handleNameSave(node);
                                                                            // Escape cancels the rename without saving.
                                                                            if (e.key === "Escape") {
                                                                                cancelRenameRef.current = true;
                                                                                setEditingTableName(null);
                                                                            }
                                                                        }}
                                                                        aria-label={t("tables.renameLabel")}
                                                                        onClick={(e) => e.stopPropagation()}
                                                                        className="h-8"
                                                                        autoFocus
                                                                    />
                                                                ) : (
                                                                    <TableTitle
                                                                        label={node.data.label}
                                                                        variant="sidebar"
                                                                        onDoubleClick={
                                                                            isLocked
                                                                                ? undefined
                                                                                : () => handleStartEdit(node)
                                                                        }
                                                                    />
                                                                )}
                                                                <div className="flex-grow" />
                                                            </div>
                                                        </AccordionTrigger>
                                                        <AccordionContent>
                                                            <MemoTableAccordionContent
                                                                node={node}
                                                                onStartEdit={() => handleStartEdit(node)}
                                                                {...(focusIndexTarget?.tableId === node.id &&
                                                                focusIndexTarget.indexId
                                                                    ? { focusIndexId: focusIndexTarget.indexId }
                                                                    : {})}
                                                                 {...(onFocusIndexHandled
                                                                     ? { onFocusIndexHandled }
                                                                     : {})}
                                                            />
                                                        </AccordionContent>
                                                    </AccordionItem>
                                                )}
                                            </SortableAccordionItem>
                                        ))}
                                    </Accordion>
                                </SortableContext>
                            </DndContext>
                        ) : (
                            <div className="text-center py-10">
                                {tableFilter ? (
                                    <>
                                        <p className="text-sm text-muted-foreground">
                                            {isCollection ? t("tables.noMatch.collection") : t("tables.noMatch.table")}
                                        </p>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="mt-4"
                                            onClick={() => setTableFilter("")}
                                        >
                                            <X className="h-4 w-4 mr-2" />
                                            {t("list.clearFilterButton")}
                                        </Button>
                                    </>
                                ) : (
                                    <p className="text-sm text-muted-foreground">
                                        {isCollection ? t("tables.empty.collection") : t("tables.empty.table")}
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

/** Memoized: the sidebar re-renders on every diagram change, including viewport saves. */
export default React.memo(TablesTab);
