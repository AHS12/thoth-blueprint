import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { colors } from "@/lib/constants";
import { type TableNodeData } from "@/lib/types";
import { useStore } from "@/store/store";
import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
} from "@xyflow/react";
import { Copy, Key, MoreHorizontal, Sparkles, Trash2 } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button } from "./ui/button";
import {
  PopoverWithArrow,
  PopoverWithArrowContent,
  PopoverWithArrowTrigger,
} from "./ui/popover-with-arrow";
import { TableTitle } from "./TableTitle";
import { ColumnTooltipBody, TableInfoPopoverBody } from "./TableNodeParts";

interface TableNodeProps extends NodeProps {
  data: TableNodeData;
  onDelete?: (ids: string[]) => void;
  onCopy?: (ids: string[]) => void;
}

function areColumnsEqual(
  prevColumns: TableNodeData["columns"],
  nextColumns: TableNodeData["columns"]
): boolean {
  if (prevColumns === nextColumns) return true;
  if (prevColumns.length !== nextColumns.length) return false;

  for (let i = 0; i < prevColumns.length; i++) {
    const prev = prevColumns[i];
    const next = nextColumns[i];
    if (!prev || !next) return false;

    if (
      prev.id !== next.id ||
      prev.name !== next.name ||
      prev.type !== next.type ||
      prev.pk !== next.pk ||
      prev.nullable !== next.nullable ||
      prev.defaultValue !== next.defaultValue ||
      prev.isUnique !== next.isUnique ||
      prev.isAutoIncrement !== next.isAutoIncrement ||
      prev.comment !== next.comment ||
      prev.enumValues !== next.enumValues ||
      prev.length !== next.length ||
      prev.precision !== next.precision ||
      prev.scale !== next.scale ||
      prev.isUnsigned !== next.isUnsigned ||
      prev.charset !== next.charset ||
      prev.collation !== next.collation ||
      prev.isGenerated !== next.isGenerated ||
      prev.generatedExpression !== next.generatedExpression ||
      prev.generatedType !== next.generatedType
    ) {
      return false;
    }
  }

  return true;
}

function areIndicesEqual(
  prevIndices: TableNodeData["indices"],
  nextIndices: TableNodeData["indices"]
): boolean {
  if (prevIndices === nextIndices) return true;
  if (!prevIndices && !nextIndices) return true;
  if (!prevIndices || !nextIndices) return false;
  if (prevIndices.length !== nextIndices.length) return false;

  for (let i = 0; i < prevIndices.length; i++) {
    const prev = prevIndices[i];
    const next = nextIndices[i];
    if (!prev || !next) return false;

    if (
      prev.id !== next.id ||
      prev.name !== next.name ||
      prev.isUnique !== next.isUnique ||
      prev.type !== next.type
    ) {
      return false;
    }

    if (prev.columns.length !== next.columns.length) return false;
    for (let j = 0; j < prev.columns.length; j++) {
      if (prev.columns[j] !== next.columns[j]) return false;
    }
  }

  return true;
}

function TableNode({
  id,
  data,
  selected,
  onDelete,
  onCopy,
}: TableNodeProps) {
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  const updateNodeInternals = useUpdateNodeInternals();
  const prevColumnsRef = useRef(data.columns);
  const selectedNodeId = useStore((state) => state.selectedNodeId);
  const isSelected = selected || selectedNodeId === id;
  const { selectedEdgeId, selectedDiagramId, diagramsMap, focusAiChatForTableNode } =
    useStore(
      useShallow((state) => ({
        selectedEdgeId: state.selectedEdgeId,
        selectedDiagramId: state.selectedDiagramId,
        diagramsMap: state.diagramsMap,
        focusAiChatForTableNode: state.focusAiChatForTableNode,
      })),
    );
  const edges = useMemo(
    () => (selectedDiagramId === null ? [] : diagramsMap.get(selectedDiagramId)?.data.edges || []),
    [selectedDiagramId, diagramsMap]
  );
  const selectedEdge = edges.find(e => e.id === selectedEdgeId);
  const isSourceTable = selectedEdge?.source === id;
  const isTargetTable = selectedEdge?.target === id;
  const sourceHandleParts = selectedEdge?.sourceHandle?.split("-") || [];
  const targetHandleParts = selectedEdge?.targetHandle?.split("-") || [];
  const sourceColId = sourceHandleParts.length > 2 ? sourceHandleParts.slice(0, -2).join("-") : "";
  const targetColId = targetHandleParts.length > 2 ? targetHandleParts.slice(0, -2).join("-") : "";




  useEffect(() => {
    if (prevColumnsRef.current !== data.columns) {
      updateNodeInternals(id);
      prevColumnsRef.current = data.columns;
    }
  }, [id, data.columns, updateNodeInternals]);

  const cardStyle = {
    border: `1px solid ${isSelected ? data.color || colors.DEFAULT_TABLE_COLOR : "hsl(var(--border))"
      }`,
    boxShadow: isSelected
      ? `0 0 8px ${data.color || colors.DEFAULT_TABLE_COLOR}40`
      : "var(--tw-shadow, 0 0 #0000)",
    width: 288,
  };

  const compositePkColumns = useMemo(
    () => data.columns.filter((c) => c.pk),
    [data.columns]
  );
  const isCompositePk = compositePkColumns.length >= 2;

  const handleStyle = {
    opacity: isSelected ? 1 : 0,
    transition: "opacity 0.15s ease-in-out",
  };

  const handleCopyFromPopover = () => {
    onCopy?.([id]);
    setIsPopoverOpen(false);
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger>
        <Card
          className="shadow-md react-flow__node-default bg-card group"
          style={cardStyle}
        >
          <CardHeader className="p-0 cursor-move relative">
            <div
              style={{
                height: "6px",
                backgroundColor: data.color || colors.DEFAULT_TABLE_COLOR,
                borderTopLeftRadius: "calc(var(--radius) - 1px)",
                borderTopRightRadius: "calc(var(--radius) - 1px)",
              }}
            ></div>
            <div className="p-2">
              <TableTitle label={data.label} variant="canvas" />
            </div>
            {isCompositePk && (
              <div className="flex justify-center pb-1">
                <Badge
                  variant="outline"
                  className="text-[10px] px-1.5 py-0 h-4 font-normal text-yellow-500 border-yellow-500/40"
                >
                  <Key className="h-2.5 w-2.5 mr-0.5" />
                  Composite PK ({compositePkColumns.length})
                </Badge>
              </div>
            )}
            <PopoverWithArrow open={isPopoverOpen} onOpenChange={setIsPopoverOpen}>
              <PopoverWithArrowTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute top-1/2 right-1 -translate-y-1/2 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </PopoverWithArrowTrigger>
              <PopoverWithArrowContent
                side="top"
                align="center"
                className="z-[10000]"
              >
                <TableInfoPopoverBody
                  data={data}
                  onCopy={handleCopyFromPopover}
                  onDelete={() => onDelete?.([id])}
                />
              </PopoverWithArrowContent>
            </PopoverWithArrow>
          </CardHeader>
          <CardContent className="p-0 divide-y">
            {data.columns?.map((col) => (
              <TooltipProvider key={col.id} delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className={`relative flex justify-between items-center text-xs py-1.5 px-4 ${((isSourceTable && col.id === sourceColId) || (isTargetTable && col.id === targetColId)) ? "bg-blue-50 dark:bg-blue-900/20" : ""}`}>
                      <Handle
                        type="target"
                        position={Position.Left}
                        id={`${col.id}-left-target`}
                        style={{
                          ...handleStyle,
                          top: "50%",
                          transform: "translateY(-50%)",
                          background: data.color || colors.DEFAULT_TABLE_COLOR,
                        }}
                        className="!w-2.5 !h-2.5"
                      />
                      <Handle
                        type="source"
                        position={Position.Left}
                        id={`${col.id}-left-source`}
                        style={{
                          ...handleStyle,
                          top: "50%",
                          transform: "translateY(-50%)",
                          background: data.color || colors.DEFAULT_TABLE_COLOR,
                        }}
                        className="!w-2.5 !h-2.5"
                      />
                      <div className="flex items-center gap-1 truncate">
                        {col.pk && (
                          <Key className="h-3 w-3 text-yellow-500 flex-shrink-0" />
                        )}
                        <span className="truncate">{col.name}</span>
                        {col.nullable && (
                          <span className="text-muted-foreground font-mono -ml-1 mr-1">
                            ?
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-muted-foreground">
                        {col.type}
                      </span>
                      <Handle
                        type="target"
                        position={Position.Right}
                        id={`${col.id}-right-target`}
                        style={{
                          ...handleStyle,
                          top: "50%",
                          transform: "translateY(-50%)",
                          background: data.color || colors.DEFAULT_TABLE_COLOR,
                        }}
                        className="!w-2.5 !h-2.5"
                      />
                      <Handle
                        type="source"
                        position={Position.Right}
                        id={`${col.id}-right-source`}
                        style={{
                          ...handleStyle,
                          top: "50%",
                          transform: "translateY(-50%)",
                          background: data.color || colors.DEFAULT_TABLE_COLOR,
                        }}
                        className="!w-2.5 !h-2.5"
                      />
                    </div>
                  </TooltipTrigger>
                  <TooltipContent
                    side="right"
                    align="start"
                    className="z-[10000] w-48 p-1.5 text-xs"
                  >
                    <ColumnTooltipBody column={col} />
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            ))}
          </CardContent>
        </Card>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => onCopy?.([id])}>
          <Copy className="h-4 w-4 mr-2" /> Copy Table
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => focusAiChatForTableNode(id)}>
          <Sparkles className="h-4 w-4 mr-2" /> Chat with AI
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => onDelete?.([id])}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 className="h-4 w-4 mr-2" /> Delete Table
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

// Memoized TableNode component with custom comparison function
const MemoizedTableNode = React.memo(TableNode, (prevProps, nextProps) => {
  // Compare essential props that affect rendering
  return (
    prevProps.id === nextProps.id &&
    prevProps.selected === nextProps.selected &&
    prevProps.data.label === nextProps.data.label &&
    prevProps.data.comment === nextProps.data.comment &&
    prevProps.data.color === nextProps.data.color &&
    prevProps.data.isLocked === nextProps.data.isLocked &&
    prevProps.data.isDeleted === nextProps.data.isDeleted &&
    areColumnsEqual(prevProps.data.columns, nextProps.data.columns) &&
    areIndicesEqual(prevProps.data.indices, nextProps.data.indices)
  );
});

MemoizedTableNode.displayName = 'TableNode';

export default MemoizedTableNode;