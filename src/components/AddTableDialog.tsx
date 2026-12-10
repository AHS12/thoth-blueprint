import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import * as z from "zod";

interface AddTableDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onCreateTable: (name: string) => void;
  existingTableNames: string[];
  /** "Table" or "Collection", from the diagram's dialect. */
  entityLabel?: string;
}

export function AddTableDialog({ isOpen, onOpenChange, onCreateTable, existingTableNames, entityLabel = "Table" }: AddTableDialogProps) {
  const { t } = useTranslation("schema");
  const isCollection = entityLabel === "Collection";
  const formSchema = z.object({
    name: z.string().min(1, isCollection ? t("addTable.errors.nameRequired.collection") : t("addTable.errors.nameRequired.table")).regex(/^[a-zA-Z0-9_]+$/, t("addTable.errors.nameInvalid")).refine(
      (name) => !existingTableNames.includes(name),
      {
        message: isCollection ? t("addTable.errors.nameTaken.collection") : t("addTable.errors.nameTaken.table"),
      }
    ),
  });

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
    },
  });

  function onSubmit(values: z.infer<typeof formSchema>) {
    onCreateTable(values.name);
    onOpenChange(false);
    form.reset();
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{isCollection ? t("addTable.title.collection") : t("addTable.title.table")}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{isCollection ? t("addTable.nameLabel.collection") : t("addTable.nameLabel.table")}</FormLabel>
                  <FormControl>
                    <Input placeholder={t("addTable.namePlaceholder")} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="submit">{isCollection ? t("addTable.create.collection") : t("addTable.create.table")}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}