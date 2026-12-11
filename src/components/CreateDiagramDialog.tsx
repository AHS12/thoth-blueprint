import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SelectableCard, SelectableCardGroup } from "@/components/SelectableCard";
import { DATABASE_CHOICE_KEYS, DATABASE_CHOICES, databaseChoice } from "@/components/databaseChoices";
import { type DatabaseType, type DiagramPlatform } from "@/lib/types";
import { useUiStore } from "@/store/uiStore";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n";
import * as z from "zod";

interface CreateDiagramDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onCreateDiagram: (values: { name: string; dbType: DatabaseType; platform?: DiagramPlatform | undefined }) => void;
  existingDiagramNames: string[];
}

/** "Untitled diagram", or "Untitled diagram 2", 3... when that's taken. */
function untitledName(existing: readonly string[]): string {
  const taken = new Set(existing.map((name) => name.toLowerCase()));
  const base = i18n.t("gallery:create.untitledName");
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const name = i18n.t("gallery:create.untitledNameNumbered", { number: n });
    if (!taken.has(name.toLowerCase())) return name;
  }
}

export function CreateDiagramDialog({ isOpen, onOpenChange, onCreateDiagram, existingDiagramNames }: CreateDiagramDialogProps) {
  const { t } = useTranslation(["gallery", "common"]);
  const formSchema = z.object({
    // Optional: an empty name becomes "Untitled diagram", so naming never blocks starting.
    name: z.string().trim().refine(
      (name) => !existingDiagramNames.includes(name),
      {
        message: t("nameTaken"),
      }
    ),
    dbType: z.enum(DATABASE_CHOICE_KEYS),
  });

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      dbType: "mysql",
    },
  });

  function onSubmit(values: z.infer<typeof formSchema>) {
    const choice = databaseChoice(values.dbType);
    const name = values.name.trim() || untitledName(existingDiagramNames);
    onCreateDiagram({ name, dbType: choice.dbType, platform: choice.platform });
    onOpenChange(false);
    form.reset();
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] flex-col sm:max-w-2xl lg:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t("create.title")}</DialogTitle>
          <DialogDescription>
            {t("create.description")}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
            <div className="-mx-1 min-h-0 flex-1 space-y-6 overflow-y-auto px-1 pb-1">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("create.nameLabel")}</FormLabel>
                  <FormControl>
                    <Input placeholder={t("create.untitledName")} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="dbType"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("create.databaseLabel")}</FormLabel>
                  <SelectableCardGroup label={t("create.databaseGroupLabel")} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {DATABASE_CHOICES.map((db, i) => {
                      const selected = field.value === db.key;
                      return (
                        <SelectableCard
                          key={db.key}
                          selected={selected}
                          tabbable={selected || (!field.value && i === 0)}
                          onSelect={() => field.onChange(db.key)}
                        >
                          <CardHeader className="flex items-center gap-3 py-3 lg:flex-col lg:items-start lg:gap-2">
                            {/* A light chip keeps every logo readable in dark mode. */}
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white p-1 ring-1 ring-border dark:bg-white/95">
                              {db.icon}
                            </span>
                            <div>
                              <CardTitle className="text-base">{db.label}</CardTitle>
                              <CardDescription className="text-xs">{db.description}</CardDescription>
                            </div>
                          </CardHeader>
                        </SelectableCard>
                      );
                    })}
                  </SelectableCardGroup>
                  <FormMessage />
                </FormItem>
              )}
            />
            </div>
            <DialogFooter className="mt-4 shrink-0 flex-row items-center justify-between gap-2 border-t pt-4 sm:justify-between">
              <button
                type="button"
                className="text-start text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                onClick={() => {
                  onOpenChange(false);
                  useUiStore.getState().setExamplesOpen(true);
                }}
              >
                {t("create.openExample")}
              </button>
              <Button type="submit">{t("create.submit")}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
