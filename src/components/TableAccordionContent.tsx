import { colors } from "@/lib/constants";
import { dataTypes } from "@/lib/db-types";
import { getDialect, isFixedKeyColumn } from "@/lib/dialects";
import {
  ARRAY_ITEM_TYPES,
  DEFAULT_ARRAY_ITEM_TYPE,
  duplicateFieldTree,
  fieldDepths,
  fieldPath,
  hasSubFields,
  insertSubField,
  isContainerField,
  moveFieldAmongSiblings,
  removeFieldTree,
  visibleFieldIndices,
} from "@/lib/document/fields";
import {
  canHoldReference,
  referenceStatus,
  referenceTargets,
  suggestReference,
  type ReferenceTarget,
} from "@/lib/document/references";
import { dismissReferenceSuggestion, setFieldReference } from "@/lib/document/referenceActions";
import { showError, showUndoable } from "@/utils/toast";
import { undo } from "@/store/history";
import { SubcollectionSettings } from "./SubcollectionSettings";
import { IconButton } from "./IconButton";
import { FirestoreIndexOptions } from "./FirestoreIndexOptions";
import { PocketBaseCollectionSettings, PocketBaseFieldOptions } from "./PocketBaseSettings";
import { RlsPolicySettings } from "./RlsPolicySettings";
import {
  type AppNode,
  type Column,
  type DatabaseType,
  type Index,
  type IndexType,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { useStore, type StoreState } from "@/store/store";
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
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Copy,
  Lightbulb,
  Link2,
  Edit,
  GripVertical,
  CircleDashed,
  Key,
  MoreHorizontal,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import { ColorPicker } from "./ColorPicker";
import { CompositePKDialog } from "./CompositePKDialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "./ui/accordion";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./ui/command";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Separator } from "./ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Textarea } from "./ui/textarea";

interface TableAccordionContentProps {
  node: AppNode;
  onStartEdit: () => void;
  focusIndexId?: string;
  onFocusIndexHandled?: () => void;
}

function SortableColumnItem({
  col,
  index,
  availableTypes,
  handleColumnUpdate,
  handleDeleteColumn,
  handleDuplicateColumn,
  isLocked: isEditorLocked,
  dbType,
  depth = 0,
  onToggleCollapse,
  onAddSubField,
  referenceOptions,
  referenceBroken,
  onSetReference,
  referenceSuggestion,
  onAcceptSuggestion,
  onDismissSuggestion,
  onPocketBaseOptions,
}: {
  col: Column;
  index: number;
  /** Nesting level of a MongoDB sub-field. */
  depth?: number;
  onToggleCollapse?: ((index: number) => void) | undefined;
  onAddSubField?: ((index: number) => void) | undefined;
  /** MongoDB: fields this one can reference; undefined hides the picker. */
  referenceOptions?: ReferenceTarget[] | undefined;
  /** Whether this field's current reference still resolves. */
  referenceBroken?: boolean | undefined;
  onSetReference?: ((index: number, target: ReferenceTarget | null) => void) | undefined;
  /** "Looks like a reference to …" for this field, if any. */
  referenceSuggestion?: { tableLabel: string } | null | undefined;
  onAcceptSuggestion?: ((index: number) => void) | undefined;
  onDismissSuggestion?: ((index: number) => void) | undefined;
  /** PocketBase: replaces the field's pass-through options. */
  onPocketBaseOptions?: ((index: number, options: Record<string, unknown>) => void) | undefined;
  availableTypes: string[];
  handleColumnUpdate: (
    index: number,
    field: keyof Column,
    value: string | number | boolean | undefined
  ) => void;
  handleDeleteColumn: (index: number) => void;
  handleDuplicateColumn: (index: number) => void;
  isLocked: boolean;
  dbType: DatabaseType;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: col.id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  const [isTypePopoverOpen, setIsTypePopoverOpen] = useState(false);
  const { t } = useTranslation(["schema", "common"]);
  const dialect = getDialect(dbType);
  // Firestore's document ID is a path segment, not a field: it can't be renamed, retyped or removed.
  const isFixedKey = isFixedKeyColumn(dbType, col);
  const isLocked = isEditorLocked || isFixedKey;
  const isField = dialect.fieldNoun === "field";
  const isContainer = dialect.nestedFields && isContainerField(col);
  const showItemType = dialect.nestedFields && col.type === "Array";

  const upperType = col.type.toUpperCase();
  const needsLength =
    (["VARCHAR", "CHAR", "BINARY", "VARBINARY", "BIT"].includes(upperType) ||
      (dbType === "mssql" && ["NVARCHAR", "NCHAR"].includes(upperType))) &&
    !(dbType === "postgres" && upperType === "VARCHAR") &&
    // SQL Server BIT is a boolean and takes no length
    !(dbType === "mssql" && upperType === "BIT");
  const needsPrecisionScale = ["DECIMAL", "NUMERIC"].includes(upperType);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="p-2 border rounded-md bg-background space-y-2"
      data-depth={depth}
    >
      <div className="flex items-center gap-2">
        {isContainer ? (
          <button
            type="button"
            className="p-0.5 -me-1 rounded text-muted-foreground hover:text-foreground"
            onClick={() => onToggleCollapse?.(index)}
            aria-label={col.isCollapsed ? t("column.expand", { name: col.name }) : t("column.collapse", { name: col.name })}
            aria-expanded={!col.isCollapsed}
          >
            {col.isCollapsed ? <ChevronRight className="rtl:-scale-x-100 h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        ) : null}
        <div
          {...attributes}
          {...(isLocked ? {} : listeners)}
          className={
            isLocked ? "cursor-not-allowed p-1 -ms-1" : "cursor-grab p-1 -ms-1"
          }
        >
          <GripVertical className="h-4 w-4 text-muted-foreground" />
        </div>
        <Input
          value={col.name}
          onChange={(e) => handleColumnUpdate(index, "name", e.target.value)}
          className="h-8 w-3/5"
          disabled={isLocked}
        />
        <Popover open={isTypePopoverOpen} onOpenChange={setIsTypePopoverOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              role="combobox"
              className="h-8 w-2/5 justify-between font-normal"
              disabled={isLocked}
            >
              <span className="truncate">{col.type}</span>
              <ChevronsUpDown className="ms-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[200px] p-0">
            <Command>
              <CommandInput placeholder={t("column.searchType")} />
              <CommandList>
                <CommandEmpty>{t("column.noType")}</CommandEmpty>
                <CommandGroup>
                  {availableTypes.map((type) => (
                    <CommandItem
                      key={type}
                      value={type}
                      onSelect={() => {
                        // Store the listed spelling: SQL types are upper case, BSON types are not (ObjectId).
                        handleColumnUpdate(index, "type", type);
                        setIsTypePopoverOpen(false);
                      }}
                    >
                      <Check
                        className={cn(
                          "me-2 h-4 w-4",
                          col.type.toLowerCase() === type.toLowerCase()
                            ? "opacity-100"
                            : "opacity-0"
                        )}
                      />
                      {type}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>
      {isFixedKey && (
        <p className="ps-8 text-xs text-muted-foreground">
          {dialect.systemFields
            ? t("column.systemField")
            : t("column.documentId")}
        </p>
      )}
      {showItemType && (
        <div className="flex items-center gap-2 ps-8">
          <Label className="text-xs text-muted-foreground shrink-0">{t("column.elements")}</Label>
          <Select
            value={col.itemType ?? DEFAULT_ARRAY_ITEM_TYPE}
            onValueChange={(value) => handleColumnUpdate(index, "itemType", value)}
            disabled={isLocked}
          >
            <SelectTrigger className="h-8 text-xs" aria-label={t("column.elementType", { name: col.name })}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(dialect.document?.arrayItemTypes ?? ARRAY_ITEM_TYPES).map((type) => (
                <SelectItem key={type} value={type}>{type}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {referenceOptions && (
        <div className="flex items-center gap-2 ps-8">
          <Label className="text-xs text-muted-foreground shrink-0 inline-flex items-center gap-1">
            <Link2 className="h-3.5 w-3.5" /> {t("column.references")}
          </Label>
          <Select
            value={col.ref ? `${col.ref.tableId}::${col.ref.columnId}` : "__none__"}
            onValueChange={(value) => {
              if (value === "__none__") onSetReference?.(index, null);
              else onSetReference?.(index, referenceOptions.find((t) => `${t.tableId}::${t.columnId}` === value) ?? null);
            }}
            disabled={isLocked}
          >
            <SelectTrigger
              className={cn("h-8 text-xs font-mono", referenceBroken && "text-amber-600 border-amber-500/60")}
              aria-label={t("column.referenceTarget", { name: col.name })}
            >
              <SelectValue placeholder={t("common:status.none")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">{t("common:status.none")}</SelectItem>
              {referenceBroken && col.ref && (
                <SelectItem value={`${col.ref.tableId}::${col.ref.columnId}`} disabled>
                  {t("column.missingTarget")}
                </SelectItem>
              )}
              {referenceOptions.map((t) => (
                <SelectItem key={`${t.tableId}::${t.columnId}`} value={`${t.tableId}::${t.columnId}`} className="font-mono text-xs">
                  {t.tableLabel}.{t.columnPath}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {referenceSuggestion && (
        <div className="flex items-center gap-2 ms-8 rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-700 dark:text-amber-300">
          <Lightbulb className="h-3.5 w-3.5 shrink-0" />
          <span className="flex-1">{t("column.suggestion", { name: referenceSuggestion.tableLabel })}</span>
          <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => onAcceptSuggestion?.(index)} disabled={isLocked}>
            {t("column.link")}
          </Button>
          <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => onDismissSuggestion?.(index)} disabled={isLocked}>
            {t("common:actions.dismiss")}
          </Button>
        </div>
      )}
      <div className="flex items-center gap-1 justify-end ps-8">
        {isContainer && (
          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2 me-auto text-xs"
            onClick={() => onAddSubField?.(index)}
            disabled={isLocked}
          >
            <Plus className="h-3.5 w-3.5 me-1" /> {t("column.subField")}
          </Button>
        )}
        <IconButton
          label={isField ? t("column.duplicate.field") : t("column.duplicate.column")}
          variant="ghost"
          className="h-8 w-8"
          onClick={() => handleDuplicateColumn(index)}
          disabled={isLocked}
        >
          <Copy className="h-4 w-4" />
        </IconButton>
        {needsLength && (
          <Input
            type="number"
            placeholder={t("column.lengthPlaceholder")}
            aria-label={t("column.lengthLabel", { name: col.name })}
            title={t("column.lengthTitle")}
            value={col.length ?? ""}
            onChange={(e) =>
              handleColumnUpdate(
                index,
                "length",
                e.target.value ? parseInt(e.target.value, 10) : undefined
              )
            }
            className="h-8 w-16"
            disabled={isLocked}
          />
        )}

        {needsPrecisionScale && (
          <>
            <Input
              type="number"
              placeholder="M"
              aria-label={t("column.precisionLabel", { name: col.name })}
              title={t("column.precisionTitle")}
              value={col.precision ?? ""}
              onChange={(e) =>
                handleColumnUpdate(
                  index,
                  "precision",
                  e.target.value ? parseInt(e.target.value, 10) : undefined
                )
              }
              className="h-8 w-16"
              disabled={isLocked}
            />
            <Input
              type="number"
              placeholder="D"
              aria-label={t("column.scaleLabel", { name: col.name })}
              title={t("column.scaleTitle")}
              value={col.scale ?? ""}
              onChange={(e) =>
                handleColumnUpdate(
                  index,
                  "scale",
                  e.target.value ? parseInt(e.target.value, 10) : undefined
                )
              }
              className="h-8 w-16"
              disabled={isLocked}
            />
          </>
        )}

        <IconButton
          label={col.nullable ? t("column.nullableOn") : t("column.nullableOff")}
          aria-pressed={!!col.nullable}
          variant="ghost"
          className="h-8 w-8"
          onClick={() => handleColumnUpdate(index, "nullable", !col.nullable)}
          disabled={isLocked}
        >
          <CircleDashed className={`h-4 w-4 ${col.nullable ? "text-info" : "text-muted-foreground"}`} />
        </IconButton>
        {!dialect.systemFields && (
        <IconButton
          label={col.pk ? t("column.primaryKeyOn") : t("column.primaryKeyOff")}
          aria-pressed={!!col.pk}
          variant="ghost"
          className="h-8 w-8"
          onClick={() => handleColumnUpdate(index, "pk", !col.pk)}
          disabled={isLocked}
        >
          <Key className={`h-4 w-4 ${col.pk ? "text-warning" : "text-muted-foreground"}`} />
        </IconButton>
        )}

        {/* A popover, not a menu: menus steal focus and typeahead from the inputs inside. */}
        <Popover>
          <PopoverTrigger asChild disabled={isLocked}>
            <IconButton label={isField ? t("column.moreOptions.field") : t("column.moreOptions.column")} variant="ghost" className="h-8 w-8" disabled={isLocked}>
              <MoreHorizontal className="h-4 w-4" />
            </IconButton>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-64 p-2 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {dialect.systemFields ? (
              <PocketBaseFieldOptions
                column={col}
                onChange={(options) => onPocketBaseOptions?.(index, options)}
                isLocked={isLocked}
              />
            ) : (
            <>
            <div className="space-y-1">
              <Label htmlFor={`default-${index}`}>{t("column.defaultValue")}</Label>
              <Input
                id={`default-${index}`}
                placeholder="NULL"
                value={col.defaultValue?.toString() ?? ""}
                onChange={(e) =>
                  handleColumnUpdate(index, "defaultValue", e.target.value)
                }
                disabled={isLocked}
              />
            </div>
            {["ENUM", "SET"].includes(col.type.toUpperCase()) && (
              <div className="space-y-1">
                <Label htmlFor={`enum-${index}`}>
                  {t("column.enumValues", { type: col.type.toUpperCase() })}
                </Label>
                <Input
                  id={`enum-${index}`}
                  placeholder={t("column.enumPlaceholder")}
                  value={col.enumValues ?? ""}
                  onChange={(e) =>
                    handleColumnUpdate(index, "enumValues", e.target.value)
                  }
                  disabled={isLocked}
                />
              </div>
            )}
            <div className="flex items-center space-x-2 rtl:space-x-reverse">
              <Checkbox
                id={`unique-${index}`}
                checked={!!col.isUnique}
                onCheckedChange={(checked) =>
                  handleColumnUpdate(index, "isUnique", !!checked)
                }
                disabled={isLocked}
              />
              <Label htmlFor={`unique-${index}`}>{t("column.unique")}</Label>
            </div>
            </>
            )}
            {dialect.sqlColumnOptions && (
            <>
            <div className="flex items-center space-x-2 rtl:space-x-reverse">
              <Checkbox
                id={`autoincrement-${index}`}
                checked={!!col.isAutoIncrement}
                onCheckedChange={(checked) =>
                  handleColumnUpdate(index, "isAutoIncrement", !!checked)
                }
                disabled={isLocked}
              />
              <Label htmlFor={`autoincrement-${index}`}>{t("column.autoincrement")}</Label>
            </div>
            <div className="flex items-center space-x-2 rtl:space-x-reverse">
              <Checkbox
                id={`unsigned-${index}`}
                checked={!!col.isUnsigned}
                onCheckedChange={(checked) =>
                  handleColumnUpdate(index, "isUnsigned", !!checked)
                }
                disabled={isLocked}
              />
              <Label htmlFor={`unsigned-${index}`}>{t("column.unsigned")}</Label>
            </div>
            </>
            )}
            <div className="space-y-1">
              <Label htmlFor={`comment-${index}`}>{t("column.comment")}</Label>
              <Textarea
                id={`comment-${index}`}
                placeholder={isField ? t("column.commentPlaceholder.field") : t("column.commentPlaceholder.column")}
                value={col.comment ?? ""}
                onChange={(e) =>
                  handleColumnUpdate(index, "comment", e.target.value)
                }
                disabled={isLocked}
              />
            </div>
            <Separator />
            <Button
              variant="destructive"
              size="sm"
              className="w-full"
              onClick={() => handleDeleteColumn(index)}
              disabled={isLocked}
            >
              {isField ? t("column.delete.field") : t("column.delete.column")}
            </Button>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}

export default function TableAccordionContent({
  node,
  onStartEdit,
  focusIndexId,
  onFocusIndexHandled,
}: TableAccordionContentProps) {
  const { diagramsMap, updateNode, deleteNodes, selectedDiagramId } = useStore(
    useShallow((state: StoreState) => ({
      diagramsMap: state.diagramsMap,
      updateNode: state.updateNode,
      deleteNodes: state.deleteNodes,
      selectedDiagramId: state.selectedDiagramId,
    }))
  );

  const diagram = diagramsMap.get(selectedDiagramId || 0);
  const { t } = useTranslation(["schema", "common"]);

  const [columns, setColumns] = useState<Column[]>([]);
  const [indices, setIndices] = useState<Index[]>([]);
  const [tableComment, setTableComment] = useState("");
  const [openAccordionItems, setOpenAccordionItems] = useState<string[]>([]);
  const [isPKDialogOpen, setIsPKDialogOpen] = useState(false);
  const indexItemRefs = useRef<Map<string, HTMLDivElement | null>>(new Map());

  // Create a Map for O(1) column lookups
  const columnsMap = useMemo(() => {
    const map = new Map<string, Column>();
    columns.forEach(col => map.set(col.id, col));
    return map;
  }, [columns]);

  const dbType = diagram?.dbType ?? 'mysql';
  // Platform-owned tables (Supabase's auth.users) are shown for relationships only.
  const isLocked = (diagram?.data.isLocked ?? false) || !!node?.data.isExternal;
  const availableTypes = dataTypes[dbType] ?? [];
  const sensors = useSensors(useSensor(PointerSensor));

  const indexTypeLabels: Record<IndexType, string> = {
    INDEX: t("indexType.default"),
    UNIQUE: t("indexType.unique"),
    FULLTEXT: t("indexType.fulltext"),
    SPATIAL: t("indexType.spatial"),
  };

  useEffect(() => {
    if (node) {
      const columnsWithIds = (node.data.columns ?? []).map((col) => ({
        ...col,
        id: col.id ?? `col_${Math.random().toString(36).substring(2, 11)}`,
      }));
      setColumns(columnsWithIds);
      const indicesWithIds = (node.data.indices ?? []).map((idx) => ({
        ...idx,
        id: idx.id ?? `idx_${Math.random().toString(36).substring(2, 11)}`,
      }));
      setIndices(indicesWithIds);
      setTableComment(node.data.comment ?? "");
    }
  }, [node]);

  useEffect(() => {
    if (!focusIndexId || !indices.some((index) => index.id === focusIndexId)) {
      return;
    }

    setOpenAccordionItems((current) =>
      current.includes("indices") ? current : [...current, "indices"],
    );

    const focusTimeout = window.setTimeout(() => {
      indexItemRefs.current.get(focusIndexId)?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
      onFocusIndexHandled?.();
    }, 50);

    return () => window.clearTimeout(focusTimeout);
  }, [focusIndexId, indices, onFocusIndexHandled]);

  if (!node || !diagram) return null;

  const isField = getDialect(dbType).fieldNoun === "field";
  const nestedView = getDialect(dbType).nestedFields && columns.some((c) => c.parentId);
  const shownColumnIndices = nestedView ? visibleFieldIndices(columns) : columns.map((_, i) => i);
  const columnDepths = nestedView ? fieldDepths(columns) : null;
  /** A column's name, or its dotted path (address.city) when fields are nested. */
  const columnLabel = (columnId: string) =>
    nestedView ? fieldPath(columns, columnId) : (columnsMap.get(columnId)?.name ?? "");

  const allTables = diagram.data.nodes ?? [];
  const showReferences = getDialect(dbType).fieldReferences;
  const referenceOptionList = showReferences ? referenceTargets(allTables) : [];
  const handleSetReference = (index: number, target: ReferenceTarget | null) => {
    const column = columns[index];
    if (!column) return;
    setFieldReference({ tableId: node.id, columnId: column.id }, target ? { tableId: target.tableId, columnId: target.columnId } : null);
  };
  const handleAcceptSuggestion = (index: number) => {
    const column = columns[index];
    const suggestion = column ? suggestReference(column, node, allTables) : null;
    if (column && suggestion) setFieldReference({ tableId: node.id, columnId: column.id }, suggestion);
  };
  const handleDismissSuggestion = (index: number) => {
    const column = columns[index];
    if (column) dismissReferenceSuggestion(node.id, column.id);
  };

  const onNodeUpdate = (updatedNode: AppNode) => {
    updateNode(updatedNode);
  };

  const onNodeDelete = (nodeId: string) => {
    deleteNodes([nodeId]);
    showUndoable(t("tableEditor.deleted", { name: node.data.label }), undo);
  };

  const handleAddColumn = () => {
    const newColumn: Column = {
      id: `col_${Date.now()}`,
      name: `new_${getDialect(dbType).fieldNoun}_${columns.length + 1}`,
      type: getDialect(dbType).defaultFieldType ?? availableTypes[0] ?? "TEXT",
      nullable: true,
    };
    const newColumns = [...columns, newColumn];
    setColumns(newColumns);
    onNodeUpdate({ ...node, data: { ...node.data, columns: newColumns } });
  };

  const nestedFields = getDialect(dbType).nestedFields;

  const commitColumns = (newColumns: Column[]) => {
    setColumns(newColumns);
    onNodeUpdate({ ...node, data: { ...node.data, columns: newColumns } });
  };

  const handleToggleCollapse = (index: number) => {
    const target = columns[index];
    if (!target) return;
    commitColumns(columns.map((c, i) => (i === index ? { ...c, isCollapsed: !c.isCollapsed } : c)));
  };

  const handleAddSubField = (index: number) => {
    const parent = columns[index];
    if (!parent) return;
    const siblings = columns.filter((c) => c.parentId === parent.id).length;
    commitColumns(
      insertSubField(columns, parent.id, {
        id: `col_${Date.now()}`,
        name: `field_${siblings + 1}`,
        type: getDialect(dbType).defaultFieldType ?? "String",
        nullable: true,
      }),
    );
  };

  const handleDeleteColumn = (index: number) => {
    const target = columns[index];
    if (target && isFixedKeyColumn(dbType, target)) return;
    if (target) showUndoable(t("column.deleted", { name: target.name }), undo);
    if (nestedFields && target) {
      commitColumns(removeFieldTree(columns, target.id));
      return;
    }
    const newColumns = columns.filter((_, i) => i !== index);
    setColumns(newColumns);
    onNodeUpdate({ ...node, data: { ...node.data, columns: newColumns } });
  };

  const handleDuplicateColumn = (index: number) => {
    const columnToDuplicate = columns[index];
    if (!columnToDuplicate) return;
    if (nestedFields) {
      let n = 0;
      commitColumns(duplicateFieldTree(columns, columnToDuplicate.id, () => `col_${Date.now()}_${n++}`));
      return;
    }

    const duplicatedColumn: Column = {
      ...columnToDuplicate,
      id: `col_${Date.now()}`,
      name: `${columnToDuplicate.name}_copy`,
      pk: false,
    };
    if (duplicatedColumn.pocketbase) {
      // A new field to PocketBase: no field id, and never a system or key field.
      const { id: _pbId, ...meta } = duplicatedColumn.pocketbase;
      void _pbId;
      duplicatedColumn.pocketbase = { ...meta, options: { ...meta.options, system: false, primaryKey: false } };
    }
    const newColumns = [...columns];
    newColumns.splice(index + 1, 0, duplicatedColumn);
    setColumns(newColumns);
    onNodeUpdate({ ...node, data: { ...node.data, columns: newColumns } });
  };

  const handleColumnUpdate = (
    index: number,
    field: keyof Column,
    value: string | number | boolean | undefined
  ) => {
    const newColumns = [...columns];
    const previous = newColumns[index];
    let updated = { ...previous, [field]: value } as Column;

    if (nestedFields && previous && (field === "type" || field === "itemType")) {
      // Sub-fields only make sense under Object / Array-of-Object; refuse to orphan them.
      if (isContainerField(previous) && !isContainerField(updated) && hasSubFields(columns, previous.id)) {
        showError(t("column.subFieldsBlockType", { name: previous.name }));
        return;
      }
      if (field === "type") {
        if (value === "Array") updated = { ...updated, itemType: previous.itemType ?? DEFAULT_ARRAY_ITEM_TYPE };
        else {
          const { itemType: _unused, ...rest } = updated;
          updated = rest as Column;
        }
      }
      // Only id-like fields can reference another collection.
      if (updated.ref && !canHoldReference(updated)) {
        const { ref: _dropped, ...rest } = updated;
        updated = rest as Column;
      }
    }
    if (!nestedFields && field === "type" && updated.ref && !canHoldReference(updated)) {
      const { ref: _dropped, ...rest } = updated;
      updated = rest as Column;
    }
    newColumns[index] = updated;

    setColumns(newColumns);
    onNodeUpdate({ ...node, data: { ...node.data, columns: newColumns } });
  };

  const handlePocketBaseOptions = (index: number, options: Record<string, unknown>) => {
    const column = columns[index];
    if (!column) return;
    commitColumns(columns.map((c, i) => (i === index ? { ...c, pocketbase: { ...c.pocketbase, type: c.type, options } } : c)));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      if (nestedFields) {
        // A field moves with its sub-fields, and only among its siblings.
        const moved = moveFieldAmongSiblings(columns, String(active.id), String(over.id));
        if (moved) commitColumns(moved);
        return;
      }
      setColumns((items) => {
        const oldIndex = items.findIndex((item) => item.id === active.id);
        const newIndex = items.findIndex((item) => item.id === over.id);
        const newColumns = arrayMove(items, oldIndex, newIndex);
        onNodeUpdate({ ...node, data: { ...node.data, columns: newColumns } });
        return newColumns;
      });
    }
  };

  const handleSavePK = (updatedColumns: Column[]) => {
    setColumns(updatedColumns);
    onNodeUpdate({ ...node, data: { ...node.data, columns: updatedColumns } });
  };

  const handleAddIndex = () => {
    const newIndex: Index = {
      id: `idx_${Date.now()}`,
      name: `${node.data.label}_index_${indices.length}`,
      columns: [],
      isUnique: false,
    };
    const newIndices = [...indices, newIndex];
    setIndices(newIndices);
    onNodeUpdate({ ...node, data: { ...node.data, indices: newIndices } });

    setOpenAccordionItems((prev) =>
      prev.includes("indices") ? prev : [...prev, "indices"]
    );
  };

  const handleIndexUpdate = (
    indexId: string,
    updatedFields: Partial<Index>
  ) => {
    const newIndices = indices.map((idx) =>
      idx.id === indexId ? { ...idx, ...updatedFields } : idx
    );
    setIndices(newIndices);
    onNodeUpdate({ ...node, data: { ...node.data, indices: newIndices } });
  };

  const handleDeleteIndex = (indexId: string) => {
    const removed = indices.find((idx) => idx.id === indexId);
    const newIndices = indices.filter((idx) => idx.id !== indexId);
    setIndices(newIndices);
    onNodeUpdate({ ...node, data: { ...node.data, indices: newIndices } });
    showUndoable(t("tableEditor.indexDeleted", { name: removed?.name ?? "" }), undo);
  };

  const handleCommentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setTableComment(e.target.value);
  };

  const handleCommentSave = () => {
    onNodeUpdate({ ...node, data: { ...node.data, comment: tableComment } });
  };

  const handleColorChange = (newColor: string) => {
    onNodeUpdate({ ...node, data: { ...node.data, color: newColor } });
  };

  return (
    <div className="space-y-4 px-1">
      {getDialect(dbType).document?.subcollections && (
        <SubcollectionSettings node={node} allNodes={allTables} isLocked={isLocked} />
      )}
      {dbType === "pocketbase" && <PocketBaseCollectionSettings node={node} isLocked={isLocked} />}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h4 className="font-semibold">{isField ? t("tableEditor.heading.field") : t("tableEditor.heading.column")}</h4>
          {columns.filter((c) => c.pk).length >= 2 && (
            <Badge variant="outline" className="text-xs font-normal text-warning border-warning/40">
              <Key className="h-3 w-3 me-1" />
              {t("tableEditor.compositePk", { count: columns.filter((c) => c.pk).length })}
            </Badge>
          )}
        </div>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={shownColumnIndices.map((i) => columns[i]?.id ?? "")}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-2">
              {shownColumnIndices.map((index) => {
                const col = columns[index];
                if (!col) return null;
                const depth = columnDepths?.get(col.id) ?? 0;
                return (
                <div key={col.id} style={depth > 0 ? { marginLeft: depth * 14 } : undefined}>
                <SortableColumnItem
                  col={col}
                  index={index}
                  depth={depth}
                  onToggleCollapse={handleToggleCollapse}
                  onAddSubField={handleAddSubField}
                  referenceOptions={showReferences && canHoldReference(col) ? referenceOptionList : undefined}
                  referenceBroken={!!col.ref && referenceStatus(col.ref, allTables) !== "ok"}
                  onSetReference={handleSetReference}
                  referenceSuggestion={showReferences ? suggestReference(col, node, allTables) : null}
                  onAcceptSuggestion={handleAcceptSuggestion}
                  onDismissSuggestion={handleDismissSuggestion}
                  onPocketBaseOptions={handlePocketBaseOptions}
                  availableTypes={availableTypes}
                  handleColumnUpdate={handleColumnUpdate}
                  handleDeleteColumn={handleDeleteColumn}
                  handleDuplicateColumn={handleDuplicateColumn}
                  isLocked={isLocked}
                  dbType={dbType}
                />
                </div>
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
        <div className="mt-4 flex gap-2">
          <Button
            className="flex-grow"
            onClick={handleAddColumn}
            disabled={isLocked}
          >
            <Plus className="h-4 w-4 me-2" /> {isField ? t("tableEditor.add.field") : t("tableEditor.add.column")}
          </Button>
          <Button
            className="flex-grow"
            variant="outline"
            onClick={handleAddIndex}
            disabled={isLocked}
          >
            <Plus className="h-4 w-4 me-2" /> {t("tableEditor.addIndex")}
          </Button>
          <Button
            variant="outline"
            onClick={() => setIsPKDialogOpen(true)}
            disabled={isLocked}
            title={t("tableEditor.managePrimaryKey")}
          >
            <Key className="h-4 w-4" />
          </Button>
        </div>
        <CompositePKDialog
          open={isPKDialogOpen}
          onOpenChange={setIsPKDialogOpen}
          columns={columns}
          onSave={handleSavePK}
        />
      </div>
      <Separator />
      <Accordion
        type="multiple"
        className="w-full"
        value={openAccordionItems}
        onValueChange={setOpenAccordionItems}
      >
        {dbType === "postgres" && !node.data.isExternal && (
          <AccordionItem value="rls">
            <AccordionTrigger>
              <span className="flex items-center gap-2">
                {t("tableEditor.rowLevelSecurity")}
                {node.data.rlsEnabled && (
                  <Badge variant="outline" className="text-[10px] font-normal text-success border-success/40">
                    {node.data.policies?.length
                      ? t("tableEditor.rlsOnCount", { count: node.data.policies.length })
                      : t("common:status.on")}
                  </Badge>
                )}
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <RlsPolicySettings node={node} isLocked={isLocked} />
            </AccordionContent>
          </AccordionItem>
        )}
        <AccordionItem value="indices">
          <AccordionTrigger>{t("tableEditor.indices")}</AccordionTrigger>
          <AccordionContent className="space-y-2 pt-2">
            {indices.map((idx) => (
              <div
                key={idx.id}
                ref={(element) => indexItemRefs.current.set(idx.id, element)}
                data-index-id={idx.id}
                className="flex items-center gap-2 p-2 border rounded-md bg-background"
              >
                <Popover>
                  <PopoverTrigger asChild disabled={isLocked}>
                    <Button
                      variant="outline"
                      className="flex-grow h-auto min-h-10 justify-start"
                    >
                      {idx.columns.length > 0 ? (
                        <div className="flex gap-1 flex-wrap">
                          {idx.columns.map((colId) => {
                            const col = columnsMap.get(colId);
                            return (
                              <Badge
                                key={colId}
                                variant="secondary"
                                className="flex items-center gap-1"
                              >
                                {col ? columnLabel(col.id) : ""}
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const newCols = idx.columns.filter(
                                      (c) => c !== colId
                                    );
                                    handleIndexUpdate(idx.id, {
                                      columns: newCols,
                                    });
                                  }}
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </Badge>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground">
                          {t("tableEditor.selectColumns")}
                        </span>
                      )}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="p-0 w-48">
                    <Command>
                      <CommandInput placeholder={t("tableEditor.searchColumns")} />
                      <CommandEmpty>{t("tableEditor.noColumnsFound")}</CommandEmpty>
                      <CommandGroup>
                        {columns.map((col) => (
                          <CommandItem
                            key={col.id}
                            onSelect={() => {
                              const newCols = idx.columns.includes(col.id)
                                ? idx.columns.filter((c) => c !== col.id)
                                : [...idx.columns, col.id];
                              handleIndexUpdate(idx.id, { columns: newCols });
                            }}
                          >
                            <Check
                              className={cn(
                                "me-2 h-4 w-4",
                                idx.columns.includes(col.id)
                                  ? "opacity-100"
                                  : "opacity-0"
                              )}
                            />
                            {columnLabel(col.id)}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </Command>
                  </PopoverContent>
                </Popover>
                <Popover>
                  <PopoverTrigger asChild disabled={isLocked}>
                    <Button size="icon" variant="ghost">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-64 p-2 space-y-4">
                    <div className="space-y-1">
                      <Label htmlFor={`index-name-${idx.id}`}>{t("tableEditor.indexName")}</Label>
                      <Input
                        id={`index-name-${idx.id}`}
                        value={idx.name}
                        onChange={(e) =>
                          handleIndexUpdate(idx.id, { name: e.target.value })
                        }
                        disabled={isLocked}
                      />
                    </div>
                    {getDialect(dbType).document?.indexFieldModes ? (
                      <FirestoreIndexOptions
                        index={idx}
                        columnLabel={columnLabel}
                        isLocked={isLocked}
                        onChange={(update) => handleIndexUpdate(idx.id, update)}
                      />
                    ) : (<>
                    <div className="space-y-1">
                      <Label htmlFor={`index-type-${idx.id}`}>{t("tableEditor.indexType")}</Label>
                      <Select
                        value={idx.type ?? (idx.isUnique ? "UNIQUE" : "INDEX")}
                        onValueChange={(value) => {
                          const nextType = value as IndexType;
                          handleIndexUpdate(idx.id, {
                            type: nextType,
                            isUnique: nextType === "UNIQUE",
                          });
                        }}
                        disabled={isLocked}
                      >
                        <SelectTrigger id={`index-type-${idx.id}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {getDialect(dbType).indexTypes.map(
                            (indexType) => (
                              <SelectItem key={indexType} value={indexType}>
                                {indexTypeLabels[indexType]}
                              </SelectItem>
                            ),
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center space-x-2 rtl:space-x-reverse">
                      <Checkbox
                        id={`index-unique-${idx.id}`}
                        checked={!!idx.isUnique}
                        onCheckedChange={(checked) => {
                          const isUnique = !!checked;
                          handleIndexUpdate(idx.id, {
                            isUnique,
                            type: isUnique ? "UNIQUE" : "INDEX",
                          });
                        }}
                        disabled={isLocked}
                      />
                      <Label htmlFor={`index-unique-${idx.id}`}>{t("indexType.unique")}</Label>
                    </div>
                    </>)}
                    <Separator />
                    <Button
                      variant="destructive"
                      size="sm"
                      className="w-full"
                      onClick={() => handleDeleteIndex(idx.id)}
                      disabled={isLocked}
                    >
                      {t("tableEditor.deleteIndex")}
                    </Button>
                  </PopoverContent>
                </Popover>
              </div>
            ))}
            {indices.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-2">
                {t("tableEditor.noIndices")}
              </p>
            )}
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="comment">
          <AccordionTrigger>{t("tableEditor.comment")}</AccordionTrigger>
          <AccordionContent>
            <Textarea
              placeholder={t("tableEditor.commentPlaceholder")}
              value={tableComment}
              onChange={handleCommentChange}
              onBlur={handleCommentSave}
              disabled={isLocked}
            />
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      <Separator />
      <div>
        <h4 className="font-semibold mb-2">{t("tableEditor.actions")}</h4>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            className="flex-grow"
            onClick={onStartEdit}
            disabled={isLocked}
          >
            <Edit className="h-4 w-4 me-2" /> {t("common:actions.rename")}
          </Button>
          <ColorPicker
            color={node.data.color || colors.DEFAULT_TABLE_COLOR}
            onColorChange={handleColorChange}
            disabled={isLocked}
          />
          <Button
            variant="destructive"
            className="flex-grow col-span-2"
            onClick={() => onNodeDelete(node.id)}
            disabled={isLocked}
          >
            <Trash2 className="h-4 w-4 me-2" /> {t("common:actions.delete")}
          </Button>
        </div>
      </div>
    </div>
  );
}
