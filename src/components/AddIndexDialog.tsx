import { type AppNode, type Index, type IndexType } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

export interface NewIndex {
  tableId: string;
  name: string;
  columns: string[];
  type: IndexType;
}

interface AddIndexDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodes: AppNode[];
  onCreateIndex: (index: NewIndex) => void;
  indexToEdit?: {
    tableId: string;
    index: Index;
  } | null;
  onUpdateIndex?: (index: NewIndex, originalIndex: Index) => void;
}

const INDEX_TYPES = [
  { value: "INDEX", labelKey: "schema:indexType.default" },
  { value: "UNIQUE", labelKey: "schema:indexType.unique" },
  { value: "FULLTEXT", labelKey: "schema:indexType.fulltext" },
  { value: "SPATIAL", labelKey: "schema:indexType.spatial" },
] as const satisfies readonly { value: IndexType; labelKey: string }[];

export default function AddIndexDialog({
  open,
  onOpenChange,
  nodes,
  onCreateIndex,
  indexToEdit,
  onUpdateIndex,
}: AddIndexDialogProps) {
  const { t } = useTranslation(["schema", "common"]);
  const firstTableId = nodes[0]?.id ?? "";
  const firstTableName = nodes[0]?.data.label ?? "";
  const editingIndexId = indexToEdit?.index.id ?? null;
  const editingTableId = indexToEdit?.tableId ?? firstTableId;
  const editingIndex = indexToEdit?.index ?? null;
  const [tableId, setTableId] = useState(firstTableId);
  const [name, setName] = useState("");
  const [columns, setColumns] = useState<string[]>([]);
  const [type, setType] = useState<IndexType>("INDEX");
  const [error, setError] = useState<string | null>(null);

  const selectedTable = useMemo(
    () => nodes.find((node) => node.id === tableId),
    [nodes, tableId],
  );

  const selectedTableColumns = selectedTable?.data.columns ?? [];

  useEffect(() => {
    if (!open) return;

    setTableId(editingTableId);
    setName(
      editingIndex?.name ?? (firstTableName ? `${firstTableName}_index` : ""),
    );
    setColumns(editingIndex?.columns ?? []);
    setType(
      editingIndex?.type ?? (editingIndex?.isUnique ? "UNIQUE" : "INDEX"),
    );
    setError(null);
  }, [editingIndex, editingIndexId, editingTableId, firstTableId, firstTableName, open]);

  const handleTableChange = (nextTableId: string) => {
    const nextTable = nodes.find((node) => node.id === nextTableId);
    setTableId(nextTableId);
    setColumns([]);
    setName(nextTable ? `${nextTable.data.label}_index` : "");
    setError(null);
  };

  const toggleColumn = (columnId: string) => {
    setColumns((current) =>
      current.includes(columnId)
        ? current.filter((id) => id !== columnId)
        : [...current, columnId],
    );
    setError(null);
  };

  const moveColumn = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= columns.length) return;

    setColumns((current) => {
      const reordered = [...current];
      const currentColumn = reordered[index];
      const nextColumn = reordered[nextIndex];
      if (!currentColumn || !nextColumn) return current;
      [reordered[index], reordered[nextIndex]] = [
        nextColumn,
        currentColumn,
      ];
      return reordered;
    });
  };

  const handleSubmit = () => {
    const trimmedName = name.trim();

    if (!selectedTable) {
      setError(t("addIndex.errors.selectTable"));
      return;
    }

    if (!trimmedName) {
      setError(t("addIndex.errors.nameRequired"));
      return;
    }

    if (columns.length === 0) {
      setError(t("addIndex.errors.selectColumn"));
      return;
    }

    const duplicateName = (selectedTable.data.indices ?? []).some(
      (index) =>
        index.id !== editingIndexId &&
        index.name.trim().toLowerCase() === trimmedName.toLowerCase(),
    );
    if (duplicateName) {
      setError(t("addIndex.errors.nameTaken"));
      return;
    }

    const submittedIndex = {
      tableId: selectedTable.id,
      name: trimmedName,
      columns,
      type,
    };

    if (editingIndex && onUpdateIndex) {
      onUpdateIndex(submittedIndex, editingIndex);
    } else {
      onCreateIndex(submittedIndex);
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editingIndex ? t("addIndex.titleEdit") : t("addIndex.titleAdd")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="index-table">{t("addIndex.table")}</Label>
            <Select
              value={tableId}
              onValueChange={handleTableChange}
              disabled={!!editingIndex}
            >
              <SelectTrigger id="index-table">
                <SelectValue placeholder={t("addIndex.selectTable")} />
              </SelectTrigger>
              <SelectContent>
                {nodes.map((node) => (
                  <SelectItem key={node.id} value={node.id}>
                    {node.data.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="index-name">{t("addIndex.indexName")}</Label>
            <Input
              id="index-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
              placeholder={t("addIndex.namePlaceholder")}
            />
          </div>

          <div className="space-y-2">
            <Label>{t("addIndex.columns")}</Label>
            <div className="max-h-44 space-y-1 overflow-y-auto rounded-md border p-2">
              {selectedTableColumns.length > 0 ? (
                selectedTableColumns.map((column) => {
                  const selectedIndex = columns.indexOf(column.id);
                  const isSelected = selectedIndex >= 0;

                  return (
                    <div
                      key={column.id}
                      className="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-muted"
                    >
                      <Checkbox
                        id={`index-column-${column.id}`}
                        checked={isSelected}
                        onCheckedChange={() => toggleColumn(column.id)}
                      />
                      <Label
                        htmlFor={`index-column-${column.id}`}
                        className="flex-1 cursor-pointer font-normal"
                      >
                        {column.name}
                      </Label>
                      {isSelected && (
                        <div className="flex items-center gap-1">
                          <span className="w-5 text-center text-xs text-muted-foreground">
                            {selectedIndex + 1}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => moveColumn(selectedIndex, -1)}
                            disabled={selectedIndex === 0}
                            aria-label={t("addIndex.moveUp", { name: column.name })}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => moveColumn(selectedIndex, 1)}
                            disabled={selectedIndex === columns.length - 1}
                            aria-label={t("addIndex.moveDown", { name: column.name })}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <p className="px-2 py-3 text-sm text-muted-foreground">
                  {t("addIndex.noColumns")}
                </p>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {t("addIndex.orderHint")}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="index-type">{t("addIndex.indexType")}</Label>
            <Select
              value={type}
              onValueChange={(value) => setType(value as IndexType)}
            >
              <SelectTrigger id="index-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INDEX_TYPES.map((indexType) => (
                  <SelectItem key={indexType.value} value={indexType.value}>
                    {t(indexType.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common:actions.cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={nodes.length === 0}>
            {editingIndex ? t("addIndex.saveChanges") : t("addIndex.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
