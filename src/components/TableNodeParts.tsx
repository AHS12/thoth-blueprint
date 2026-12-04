import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { type Column, type TableNodeData } from "@/lib/types";
import { Copy, Trash2 } from "lucide-react";
import { Button } from "./ui/button";

/**
 * Pieces of the table card that are shared by the React Flow node
 * (TableNode) and the GPU canvas overlay, so both show identical content.
 */

/** Body of the table's "more" popover: comment, indices and quick actions. */
export function TableInfoPopoverBody({
  data,
  onCopy,
  onDelete,
}: {
  data: TableNodeData;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const columnName = (id: string) => data.columns.find((column) => column.id === id)?.name || "unknown";
  return (
    <div className="space-y-2">
      {data.comment && (
        <div>
          <p className="font-semibold text-foreground">Comment:</p>
          <p className="text-muted-foreground break-words">{data.comment}</p>
        </div>
      )}
      {data.indices && data.indices.length > 0 && (
        <div>
          <p className="font-semibold text-foreground mb-1">Indices:</p>
          <div className="space-y-1">
            {data.indices.map((index) => (
              <div key={index.id} className="text-muted-foreground">
                <div className="flex items-center gap-1">
                  <span className="font-semibold text-foreground truncate">{index.name}</span>
                  {index.isUnique && (
                    <Badge variant="outline" className="px-1 py-0 text-[10px]">
                      Unique
                    </Badge>
                  )}
                </div>
                <p className="break-all">({index.columns.map(columnName).join(", ")})</p>
              </div>
            ))}
          </div>
        </div>
      )}
      <Separator />
      <Button variant="outline" size="sm" className="w-full h-auto py-1 px-2 text-xs" onClick={onCopy}>
        <Copy className="h-3 w-3 mr-1" /> Copy Table
      </Button>
      <Button variant="destructive" size="sm" className="w-full h-auto py-1 px-2 text-xs" onClick={onDelete}>
        <Trash2 className="h-3 w-3 mr-1" /> Delete Table
      </Button>
    </div>
  );
}

/** Body of the tooltip shown when hovering a column row. */
export function ColumnTooltipBody({ column: col }: { column: Column }) {
  return (
    <div className="space-y-1">
      <div className="flex justify-between items-center font-semibold">
        <span>{col.name}</span>
        <span className="text-primary">{col.type}</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {col.pk && <Badge variant="outline">Primary</Badge>}
        {col.isUnique && <Badge variant="outline">Unique</Badge>}
        {col.nullable === false && <Badge variant="outline">Not Null</Badge>}
        {col.isAutoIncrement && <Badge variant="outline">Autoincrement</Badge>}
        {col.isUnsigned && <Badge variant="outline">Unsigned</Badge>}
      </div>
      {col.type.toUpperCase() === "ENUM" && col.enumValues && (
        <div>
          <p className="font-semibold text-foreground">Enum:</p>
          <p className="text-muted-foreground break-all">{col.enumValues}</p>
        </div>
      )}
      <div className="space-y-0.5 text-muted-foreground">
        <p>
          <span className="font-semibold text-foreground">Default:</span> {col.defaultValue || "Not set"}
        </p>
        <p>
          <span className="font-semibold text-foreground">Comment:</span> {col.comment || "Not set"}
        </p>
      </div>
    </div>
  );
}
