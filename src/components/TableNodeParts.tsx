import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { type Column, type TableNodeData } from "@/lib/types";
import { Copy, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";

/**
 * HTML pieces of the table card that the canvas shows over the GPU drawing:
 * the column tooltip and the table info popover.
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
  const { t } = useTranslation("schema");
  const columnName = (id: string) => data.columns.find((column) => column.id === id)?.name || t("tableInfo.unknownColumn");
  return (
    <div className="space-y-2">
      {data.comment && (
        <div>
          <p className="font-semibold text-foreground">{t("tableInfo.comment")}</p>
          <p className="text-muted-foreground break-words">{data.comment}</p>
        </div>
      )}
      {data.indices && data.indices.length > 0 && (
        <div>
          <p className="font-semibold text-foreground mb-1">{t("tableInfo.indices")}</p>
          <div className="space-y-1">
            {data.indices.map((index) => (
              <div key={index.id} className="text-muted-foreground">
                <div className="flex items-center gap-1">
                  <span className="font-semibold text-foreground truncate">{index.name}</span>
                  {index.isUnique && (
                    <Badge variant="outline" className="px-1 py-0 text-[10px]">
                      {t("tableInfo.unique")}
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
        <Copy className="h-3 w-3 me-1" /> {t("tableInfo.copyTable")}
      </Button>
      <Button variant="destructive" size="sm" className="w-full h-auto py-1 px-2 text-xs" onClick={onDelete}>
        <Trash2 className="h-3 w-3 me-1" /> {t("tableInfo.deleteTable")}
      </Button>
    </div>
  );
}

/** Body of the tooltip shown when hovering a column row. */
export function ColumnTooltipBody({ column: col }: { column: Column }) {
  const { t } = useTranslation("schema");
  return (
    <div className="space-y-1">
      <div className="flex justify-between items-center font-semibold">
        <span>{col.name}</span>
        <span className="text-primary">{col.type}</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {col.pk && <Badge variant="outline">{t("columnTooltip.primary")}</Badge>}
        {col.isUnique && <Badge variant="outline">{t("columnTooltip.unique")}</Badge>}
        {col.nullable === false && <Badge variant="outline">{t("columnTooltip.notNull")}</Badge>}
        {col.isAutoIncrement && <Badge variant="outline">{t("columnTooltip.autoincrement")}</Badge>}
        {col.isUnsigned && <Badge variant="outline">{t("columnTooltip.unsigned")}</Badge>}
      </div>
      {col.type.toUpperCase() === "ENUM" && col.enumValues && (
        <div>
          <p className="font-semibold text-foreground">{t("columnTooltip.enum")}</p>
          <p className="text-muted-foreground break-all">{col.enumValues}</p>
        </div>
      )}
      <div className="space-y-0.5 text-muted-foreground">
        <p>
          <span className="font-semibold text-foreground">{t("columnTooltip.default")}</span> {col.defaultValue || t("columnTooltip.notSet")}
        </p>
        <p>
          <span className="font-semibold text-foreground">{t("columnTooltip.comment")}</span> {col.comment || t("columnTooltip.notSet")}
        </p>
      </div>
    </div>
  );
}
