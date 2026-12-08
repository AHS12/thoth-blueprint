import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { ScrollArea } from "@/components/ui/scroll-area";
import { CANVAS_GESTURES, SHORTCUT_SECTIONS, SHORTCUTS, shortcutKeys } from "@/lib/commands/shortcuts";

interface ShortcutsDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

function Row({ title, keys }: { title: string; keys: readonly string[] }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5 text-sm">
      <span>{title}</span>
      <span className="flex shrink-0 items-center gap-1">
        {keys.map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </span>
    </div>
  );
}

/** Every shortcut, generated from the same registry the key handler and the palette use. */
export function ShortcutsDialog({ isOpen, onOpenChange }: ShortcutsDialogProps) {
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard Shortcuts</DialogTitle>
          <DialogDescription>
            Everything else is in the command palette: press <Kbd className="inline-flex">{shortcutKeys(SHORTCUTS["app.commandPalette"]).join(" ")}</Kbd> and type.
          </DialogDescription>
        </DialogHeader>
        <ScrollArea className="max-h-[60vh] pr-3">
          <div className="space-y-4">
            {SHORTCUT_SECTIONS.map((section) => (
              <section key={section.title}>
                <h4 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{section.title}</h4>
                <div className="divide-y">
                  {section.items.map((item) => (
                    <Row key={item.id} title={item.title} keys={shortcutKeys(SHORTCUTS[item.id])} />
                  ))}
                </div>
              </section>
            ))}
            <section>
              <h4 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Canvas</h4>
              <div className="divide-y">
                {CANVAS_GESTURES.map((gesture) => (
                  <Row key={gesture.title} title={gesture.title} keys={gesture.keys} />
                ))}
              </div>
            </section>
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
