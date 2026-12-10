import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { entityLabel, getDialect } from "@/lib/dialects";
import { diagramEdges } from "@/lib/document/references";
import { type CheckpointType, type DatabaseType, type Diagram, type DiagramCheckpoint } from "@/lib/types";
import { cn } from "@/lib/utils";
import { isToday, isYesterday } from "date-fns";
import { formatDayHeading } from "@/i18n/format";
import { useFormat } from "@/i18n/hooks";
import { ArrowLeft, Bot, History, Minus, Plus, RotateCcw, Save, Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

interface CheckpointHistoryDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    checkpoints: DiagramCheckpoint[];
    onRestore: (checkpointId: number) => void;
    onCreateCheckpoint?: () => Promise<void> | void;
    /** The diagram as it is now, to show what restoring would change. */
    current?: Pick<Diagram, "dbType" | "data"> | undefined;
}

type Filter = "all" | "manual" | "automatic";

const TYPE_STYLE: Record<CheckpointType, { label: string; dot: string; icon: typeof Save }> = {
    manual: { label: "Manual", dot: "bg-primary border-primary", icon: Save },
    automatic: { label: "Automatic", dot: "bg-background border-muted-foreground/60", icon: Bot },
    migration: { label: "Baseline", dot: "bg-amber-500 border-amber-500", icon: Sparkles },
};

interface Snapshot {
    tables: Map<string, string>;
    relationships: number;
    notes: number;
    zones: number;
}

function snapshotOf(dbType: DatabaseType | undefined, data: Diagram["data"]): Snapshot {
    const tables = new Map(
        (data.nodes ?? []).filter((node) => !node.data?.isDeleted).map((node) => [node.id, node.data.label]),
    );
    const relationships = diagramEdges({ dbType: dbType ?? "mysql", data }).filter(
        (edge) => tables.has(edge.source) && tables.has(edge.target),
    ).length;
    return { tables, relationships, notes: data.notes?.length ?? 0, zones: data.zones?.length ?? 0 };
}

function dayHeading(date: Date): string {
    if (isToday(date)) return "Today";
    if (isYesterday(date)) return "Yesterday";
    return formatDayHeading(date);
}

function titleOf(checkpoint: DiagramCheckpoint): string {
    if (checkpoint.label) return checkpoint.label;
    if (checkpoint.type === "automatic") return "Automatic checkpoint";
    if (checkpoint.type === "migration") return "Baseline checkpoint";
    return "Manual checkpoint";
}

function Delta({ value }: { value: number }) {
    if (value === 0) return <span className="text-xs text-muted-foreground">no change</span>;
    return (
        <span className={cn("text-xs font-medium", value > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")}>
            {value > 0 ? `+${value}` : value} vs now
        </span>
    );
}

/**
 * Checkpoint history: a timeline of the diagram's checkpoints on the left and, on the right,
 * what the selected one holds and what restoring it would change compared with the diagram now.
 */
export function CheckpointHistoryDialog({
    isOpen,
    onOpenChange,
    checkpoints,
    onRestore,
    onCreateCheckpoint,
    current,
}: CheckpointHistoryDialogProps) {
    const { formatDate, formatRelativeTime } = useFormat();
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [filter, setFilter] = useState<Filter>("all");
    const [confirming, setConfirming] = useState(false);
    const [isCreatingCheckpoint, setIsCreatingCheckpoint] = useState(false);
    const listRef = useRef<HTMLDivElement | null>(null);
    /** Phones show one pane at a time: the list, or the selected checkpoint's details. */
    const [showDetails, setShowDetails] = useState(false);

    const visible = useMemo(
        () => (filter === "all" ? checkpoints : checkpoints.filter((c) => (filter === "manual" ? c.type !== "automatic" : c.type === "automatic"))),
        [checkpoints, filter],
    );

    const groups = useMemo(() => {
        const result: { heading: string; items: DiagramCheckpoint[] }[] = [];
        for (const checkpoint of visible) {
            const heading = dayHeading(new Date(checkpoint.createdAt));
            const last = result[result.length - 1];
            if (last?.heading === heading) last.items.push(checkpoint);
            else result.push({ heading, items: [checkpoint] });
        }
        return result;
    }, [visible]);

    // Each opening starts on the newest checkpoint.
    useEffect(() => {
        if (isOpen) {
            setSelectedId(checkpoints[0]?.id ?? null);
            setShowDetails(false);
        }
        // Only on open: later list changes keep the user's selection.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    // Keep the selection on a visible checkpoint when the list or filter changes.
    useEffect(() => {
        if (!isOpen) return;
        if (!visible.some((c) => c.id === selectedId)) setSelectedId(visible[0]?.id ?? null);
    }, [isOpen, visible, selectedId]);

    useEffect(() => {
        setConfirming(false);
    }, [selectedId, isOpen]);

    const selected = useMemo(() => checkpoints.find((c) => c.id === selectedId), [checkpoints, selectedId]);
    const dbType = current?.dbType;
    const tablesWord = entityLabel(dbType, true);
    const relationshipsWord = getDialect(dbType).fieldReferences ? "References" : "Relationships";

    const comparison = useMemo(() => {
        if (!selected) return null;
        const then = snapshotOf(dbType, selected.data);
        const now = current ? snapshotOf(dbType, current.data) : null;
        const brought = now ? [...then.tables].filter(([id]) => !now.tables.has(id)).map(([, name]) => name) : [];
        const dropped = now ? [...now.tables].filter(([id]) => !then.tables.has(id)).map(([, name]) => name) : [];
        return { then, now, brought, dropped };
    }, [selected, current, dbType]);

    const handleCreateCheckpoint = async () => {
        if (!onCreateCheckpoint || isCreatingCheckpoint) return;
        setIsCreatingCheckpoint(true);
        try {
            await onCreateCheckpoint();
        } finally {
            setIsCreatingCheckpoint(false);
        }
    };

    const moveSelection = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const index = visible.findIndex((c) => c.id === selectedId);
        const next = visible[Math.min(visible.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)))];
        if (next?.id !== undefined) {
            setSelectedId(next.id);
            listRef.current?.querySelector(`[data-checkpoint-id="${next.id}"]`)?.scrollIntoView({ block: "nearest" });
        }
    };

    const counts = [
        { label: tablesWord, then: comparison?.then.tables.size ?? 0, now: comparison?.now?.tables.size },
        { label: relationshipsWord, then: comparison?.then.relationships ?? 0, now: comparison?.now?.relationships },
        { label: "Notes", then: comparison?.then.notes ?? 0, now: comparison?.now?.notes },
        { label: "Zones", then: comparison?.then.zones ?? 0, now: comparison?.now?.zones },
    ];

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent
                className="flex h-[min(680px,calc(100dvh-1rem))] max-w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl lg:max-w-4xl"
                onOpenAutoFocus={(event) => {
                    // Start on the list (arrow keys browse it), not on the Create button.
                    event.preventDefault();
                    listRef.current?.focus({ preventScroll: true });
                }}
            >
                <DialogHeader className="shrink-0 space-y-1 border-b px-4 py-3 pr-12 text-left sm:px-6 sm:py-4">
                    <DialogTitle className="flex items-center gap-2">
                        <History className="h-5 w-5 text-muted-foreground" />
                        Checkpoint History
                    </DialogTitle>
                    <DialogDescription className="max-sm:text-xs">
                        Checkpoints are saved copies of this diagram. Restore one to go back to it; your current
                        version is saved as a checkpoint first.
                    </DialogDescription>
                </DialogHeader>

                {checkpoints.length === 0 ? (
                    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 py-14 text-center">
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                            <History className="h-6 w-6 text-muted-foreground" />
                        </div>
                        <div className="space-y-1">
                            <p className="font-medium">No checkpoints yet</p>
                            <p className="max-w-sm text-sm text-muted-foreground">
                                Checkpoints are made automatically as you work, or create one now before a big change.
                            </p>
                        </div>
                        {onCreateCheckpoint && (
                            <Button size="sm" onClick={handleCreateCheckpoint} disabled={isCreatingCheckpoint}>
                                <Save className="mr-2 h-4 w-4" />
                                {isCreatingCheckpoint ? "Creating…" : "Create Checkpoint"}
                            </Button>
                        )}
                    </div>
                ) : (
                    <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                        {/* Timeline */}
                        <div className={cn("min-h-0 flex-col lg:flex lg:border-r", showDetails ? "hidden" : "flex")}>
                            <div className="flex items-center justify-between gap-2 px-4 py-3">
                                <ToggleGroup
                                    type="single"
                                    size="sm"
                                    value={filter}
                                    onValueChange={(value) => value && setFilter(value as Filter)}
                                    aria-label="Show checkpoints"
                                >
                                    <ToggleGroupItem value="all" className="h-7 px-2.5 text-xs">All</ToggleGroupItem>
                                    <ToggleGroupItem value="manual" className="h-7 px-2.5 text-xs">Manual</ToggleGroupItem>
                                    <ToggleGroupItem value="automatic" className="h-7 px-2.5 text-xs">Automatic</ToggleGroupItem>
                                </ToggleGroup>
                                {onCreateCheckpoint && (
                                    <Button variant="outline" size="sm" className="h-7" onClick={handleCreateCheckpoint} disabled={isCreatingCheckpoint}>
                                        <Save className="mr-1.5 h-3.5 w-3.5" />
                                        {isCreatingCheckpoint ? "Creating…" : "Create"}
                                    </Button>
                                )}
                            </div>
                            <div
                                ref={listRef}
                                role="listbox"
                                aria-label="Checkpoints"
                                tabIndex={0}
                                onKeyDown={moveSelection}
                                className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 outline-none"
                            >
                                {visible.length === 0 && (
                                    <p className="px-3 py-6 text-sm text-muted-foreground">No {filter} checkpoints.</p>
                                )}
                                {groups.map((group) => (
                                    <div key={group.heading} className="mb-2">
                                        <div className="sticky top-0 z-10 bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground">
                                            {group.heading}
                                        </div>
                                        <div className="relative">
                                            {group.items.map((checkpoint, itemIndex) => {
                                                const isLast = itemIndex === group.items.length - 1;
                                                const style = TYPE_STYLE[checkpoint.type];
                                                const isSelected = checkpoint.id === selectedId;
                                                const created = new Date(checkpoint.createdAt);
                                                return (
                                                    <button
                                                        key={checkpoint.id}
                                                        type="button"
                                                        role="option"
                                                        aria-selected={isSelected}
                                                        data-checkpoint-id={checkpoint.id}
                                                        onClick={() => {
                                                            if (checkpoint.id === undefined) return;
                                                            setSelectedId(checkpoint.id);
                                                            setShowDetails(true);
                                                        }}
                                                        className={cn(
                                                            "relative flex w-full items-start gap-3 rounded-md px-3 py-2 text-left transition-colors",
                                                            isSelected ? "bg-accent" : "hover:bg-muted/60",
                                                        )}
                                                    >
                                                        {/* Timeline rail: from this dot's centre down to the next one's
                                                            (dot: 10px wide at left 12px, centre 17px from the left and 19px from the top). */}
                                                        {!isLast && (
                                                            <span className="absolute left-[16.5px] top-[19px] -bottom-[19px] w-px bg-border" aria-hidden />
                                                        )}
                                                        <span
                                                            className={cn("relative z-10 mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full border-2", style.dot)}
                                                            aria-hidden
                                                        />
                                                        <span className="min-w-0 flex-1">
                                                            <span className="flex items-baseline gap-2">
                                                                <span className="truncate text-sm font-medium">{titleOf(checkpoint)}</span>
                                                                <span className="shrink-0 text-xs text-muted-foreground">#{checkpoint.checkpointNumber}</span>
                                                            </span>
                                                            <span className="block text-xs text-muted-foreground" title={formatDate(created, "PPpp")}>
                                                                {formatDate(created, "p")} · {formatRelativeTime(created)}
                                                            </span>
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="border-t px-4 py-2 text-xs text-muted-foreground">
                                {visible.length} of {checkpoints.length} checkpoints · ↑ ↓ to browse
                            </div>
                        </div>

                        {/* Details */}
                        <div className={cn("min-h-0 flex-col overflow-y-auto p-4 sm:p-5 lg:flex", showDetails ? "flex" : "hidden")}>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="-ml-2 mb-2 self-start lg:hidden"
                                onClick={() => setShowDetails(false)}
                            >
                                <ArrowLeft className="mr-1.5 h-4 w-4" />
                                All checkpoints
                            </Button>
                            {!selected || !comparison ? (
                                <p className="text-sm text-muted-foreground">Select a checkpoint to see what it holds.</p>
                            ) : (
                                <>
                                    <div className="space-y-1">
                                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                            {(() => {
                                                const Icon = TYPE_STYLE[selected.type].icon;
                                                return <Icon className="h-3.5 w-3.5" />;
                                            })()}
                                            <span>{TYPE_STYLE[selected.type].label} · #{selected.checkpointNumber}</span>
                                            {selected.appVersion && <span>· v{selected.appVersion}</span>}
                                        </div>
                                        <h3 className="text-lg font-semibold leading-snug">{titleOf(selected)}</h3>
                                        <p className="text-sm text-muted-foreground">
                                            {formatDate(new Date(selected.createdAt), "PPpp")} ·{" "}
                                            {formatRelativeTime(new Date(selected.createdAt))}
                                        </p>
                                    </div>

                                    <div className="mt-5 grid grid-cols-2 gap-2">
                                        {counts.map((count) => (
                                            <div key={count.label} className="rounded-md border px-3 py-2">
                                                <div className="text-xs text-muted-foreground">{count.label}</div>
                                                <div className="flex items-baseline justify-between gap-2">
                                                    <span className="text-xl font-semibold tabular-nums">{count.then}</span>
                                                    {count.now !== undefined && <Delta value={count.then - count.now} />}
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {(comparison.brought.length > 0 || comparison.dropped.length > 0) && (
                                        <div className="mt-4 space-y-2 text-sm">
                                            <p className="text-xs font-medium text-muted-foreground">Restoring would</p>
                                            {comparison.brought.length > 0 && (
                                                <p className="flex items-start gap-2">
                                                    <Plus className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                                    <span>
                                                        bring back <span className="font-medium">{comparison.brought.slice(0, 4).join(", ")}</span>
                                                        {comparison.brought.length > 4 && ` and ${comparison.brought.length - 4} more`}
                                                    </span>
                                                </p>
                                            )}
                                            {comparison.dropped.length > 0 && (
                                                <p className="flex items-start gap-2">
                                                    <Minus className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                                                    <span>
                                                        remove <span className="font-medium">{comparison.dropped.slice(0, 4).join(", ")}</span>
                                                        {comparison.dropped.length > 4 && ` and ${comparison.dropped.length - 4} more`}
                                                    </span>
                                                </p>
                                            )}
                                        </div>
                                    )}

                                    <div className="mt-auto pt-6">
                                        {confirming ? (
                                            <div className="space-y-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
                                                <p className="text-sm">
                                                    Replace the diagram with checkpoint #{selected.checkpointNumber}? Your current
                                                    version is saved as a new checkpoint first, so you can come back to it.
                                                </p>
                                                <div className="flex justify-end gap-2">
                                                    <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                                                        <ArrowLeft className="mr-1.5 h-4 w-4" />
                                                        Cancel
                                                    </Button>
                                                    <Button size="sm" onClick={() => selected.id !== undefined && onRestore(selected.id)}>
                                                        <RotateCcw className="mr-1.5 h-4 w-4" />
                                                        Restore
                                                    </Button>
                                                </div>
                                            </div>
                                        ) : (
                                            <Button className="w-full" onClick={() => setConfirming(true)}>
                                                <RotateCcw className="mr-2 h-4 w-4" />
                                                Restore this checkpoint
                                            </Button>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
