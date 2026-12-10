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
import { ZONE_COLORS } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import * as z from "zod";
import type { TFunction } from "i18next";

/** A zone colour's name in the current language; `name` is the English name from `ZONE_COLORS`. */
function zoneColorName(t: TFunction<"schema">, name: string): string {
  switch (name) {
    case "Blue": return t("zone.colors.blue");
    case "Green": return t("zone.colors.green");
    case "Red": return t("zone.colors.red");
    case "Yellow": return t("zone.colors.yellow");
    case "Purple": return t("zone.colors.purple");
    case "Gray": return t("zone.colors.gray");
    default: return name;
  }
}

interface AddZoneDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onCreateZone: (name: string, color?: string) => void;
  existingZoneNames: string[];
}

export function AddZoneDialog({ isOpen, onOpenChange, onCreateZone, existingZoneNames }: AddZoneDialogProps) {
  const { t } = useTranslation("schema");

  const formSchema = z.object({
    name: z.string().min(1, t("zone.nameRequired")).refine(
      (name) => !existingZoneNames.includes(name),
      {
        message: t("zone.nameTaken"),
      }
    ),
    color: z.string().optional(),
  });

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      color: ZONE_COLORS[0]?.value || "",
    },
  });

  function onSubmit(values: z.infer<typeof formSchema>) {
    onCreateZone(values.name, values.color);
    onOpenChange(false);
    form.reset();
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{t("zone.add.title")}</DialogTitle>
          <DialogDescription>{t("zone.add.description")}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("zone.nameLabel")}</FormLabel>
                  <FormControl>
                    <Input placeholder={t("zone.namePlaceholder")} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="color"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("zone.color")}</FormLabel>
                  <div className="flex gap-2 flex-wrap">
                    {ZONE_COLORS.map((color) => (
                      <div
                        key={color.name}
                        className={cn(
                          "w-8 h-8 rounded-full cursor-pointer border-2 transition-all",
                          field.value === color.value ? "border-primary scale-110" : "border-transparent hover:scale-105"
                        )}
                        style={{ backgroundColor: color.value, borderColor: field.value === color.value ? undefined : color.border }}
                        onClick={() => field.onChange(color.value)}
                        title={zoneColorName(t, color.name)}
                      />
                    ))}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="submit">{t("zone.add.submit")}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}