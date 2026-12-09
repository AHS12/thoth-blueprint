import { Button } from "@/components/ui/button";
import { Bot, FileCode2, Plus } from "lucide-react";

/** Shown over an empty canvas: the first steps, instead of a blank grid. */
export function EmptyCanvasOverlay({
  entity,
  isLocked,
  onAddTable,
  onOpenDbml,
  onAskAi,
}: {
  /** "table" or "collection". */
  entity: string;
  isLocked: boolean;
  onAddTable: () => void;
  onOpenDbml?: (() => void) | undefined;
  onAskAi: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 z-[4] flex items-center justify-center p-4">
      <div className="pointer-events-auto max-w-sm rounded-lg border bg-background/95 p-5 text-center shadow-sm">
        <h2 className="text-base font-semibold">This diagram is empty</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {isLocked
            ? "Unlock the diagram to start adding to it."
            : `Add your first ${entity}, write the schema as DBML, or describe it to the schema assistant.`}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <Button size="sm" onClick={onAddTable} disabled={isLocked}>
            <Plus className="mr-1.5 h-4 w-4" /> Add {entity}
          </Button>
          {onOpenDbml && (
            <Button size="sm" variant="outline" onClick={onOpenDbml} disabled={isLocked}>
              <FileCode2 className="mr-1.5 h-4 w-4" /> Write DBML
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onAskAi}>
            <Bot className="mr-1.5 h-4 w-4" /> Ask AI
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Tip: right-click the canvas for more, or press Ctrl + K.</p>
      </div>
    </div>
  );
}
