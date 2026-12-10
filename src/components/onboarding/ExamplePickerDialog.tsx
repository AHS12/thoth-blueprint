import { databaseChoice } from "@/components/databaseChoices";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EXAMPLES, openExample, type ExampleKey } from "@/lib/examples";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/store/uiStore";
import { showError } from "@/utils/toast";
import { Loader2 } from "lucide-react";
import { useState } from "react";

/** Picks a ready-made example diagram and opens it as a new, editable diagram. */
export function ExamplePickerDialog() {
  const open = useUiStore((state) => state.examplesOpen);
  const setOpen = useUiStore((state) => state.setExamplesOpen);
  const [loading, setLoading] = useState<ExampleKey | null>(null);

  const pick = async (key: ExampleKey) => {
    setLoading(key);
    try {
      await openExample(key);
      setOpen(false);
    } catch (error) {
      console.error("Failed to open example:", error);
      showError("That example could not be opened. Please report it if it keeps happening.");
    } finally {
      setLoading(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !loading && setOpen(next)}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Open an example</DialogTitle>
          <DialogDescription>
            Each example opens as a new diagram of your own: explore it, change it, or delete it when you're done.
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 grid-cols-1 gap-3 overflow-y-auto sm:grid-cols-2">
          {EXAMPLES.map((example) => {
            const choice = databaseChoice(example.database);
            const isLoading = loading === example.key;
            return (
              <button
                key={example.key}
                type="button"
                disabled={loading !== null}
                onClick={() => void pick(example.key)}
                className={cn(
                  "flex flex-col items-start gap-2 rounded-lg border bg-card p-4 text-left transition-colors",
                  "hover:border-primary/60 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  "disabled:cursor-wait disabled:opacity-70",
                )}
              >
                <div className="flex w-full items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white p-1 ring-1 ring-border dark:bg-white/95">
                    {choice.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-tight">{example.title}</p>
                    <p className="text-xs text-muted-foreground">{example.platform}</p>
                  </div>
                  {isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Opening" />}
                </div>
                <p className="text-sm text-muted-foreground">{example.summary}</p>
              </button>
            );
          })}
        </div>
        <div className="flex justify-end">
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={loading !== null}>
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
