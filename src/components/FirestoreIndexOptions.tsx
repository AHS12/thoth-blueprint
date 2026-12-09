import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type FirestoreIndexFieldMode, type Index } from "@/lib/types";

const MODE_LABELS: Record<FirestoreIndexFieldMode, string> = {
  ASCENDING: "Ascending",
  DESCENDING: "Descending",
  CONTAINS: "Array contains",
};

/**
 * Firestore composite index options: query scope and, per field, ascending,
 * descending or array-contains. Firestore has no unique indexes.
 */
export function FirestoreIndexOptions({
  index,
  columnLabel,
  isLocked,
  onChange,
}: {
  index: Index;
  columnLabel: (columnId: string) => string;
  isLocked: boolean;
  onChange: (update: Partial<Index>) => void;
}) {
  const setMode = (columnId: string, mode: FirestoreIndexFieldMode) => {
    const modes = { ...(index.fieldModes ?? {}) };
    if (mode === "ASCENDING") delete modes[columnId];
    else modes[columnId] = mode;
    onChange({ fieldModes: modes });
  };
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor={`index-scope-${index.id}`}>Query scope</Label>
        <Select
          value={index.queryScope ?? "COLLECTION"}
          onValueChange={(value) => onChange({ queryScope: value === "COLLECTION_GROUP" ? "COLLECTION_GROUP" : "COLLECTION" })}
          disabled={isLocked}
        >
          <SelectTrigger id={`index-scope-${index.id}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="COLLECTION">Collection</SelectItem>
            <SelectItem value="COLLECTION_GROUP">Collection group</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {index.columns.length > 0 && (
        <div className="space-y-1">
          <Label>Fields</Label>
          {index.columns.map((columnId) => (
            <div key={columnId} className="flex items-center gap-2">
              <span className="font-mono text-xs truncate flex-1" title={columnLabel(columnId)}>
                {columnLabel(columnId)}
              </span>
              <Select
                value={index.fieldModes?.[columnId] ?? "ASCENDING"}
                onValueChange={(value) => setMode(columnId, value as FirestoreIndexFieldMode)}
                disabled={isLocked}
              >
                <SelectTrigger className="h-8 w-36 text-xs" aria-label={`Order of ${columnLabel(columnId)}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(MODE_LABELS) as FirestoreIndexFieldMode[]).map((mode) => (
                    <SelectItem key={mode} value={mode} className="text-xs">
                      {MODE_LABELS[mode]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
