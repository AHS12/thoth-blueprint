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
import { Textarea } from "@/components/ui/textarea";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import * as z from "zod";

/** Built per render so the message is in the current language. */
const createFormSchema = (message: string) =>
  z.object({
    text: z.string().min(1, message),
  });

type FormValues = z.infer<ReturnType<typeof createFormSchema>>;

interface EditNoteDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  initialText: string;
  onUpdateNote: (text: string) => void;
}

export function EditNoteDialog({ isOpen, onOpenChange, initialText, onUpdateNote }: EditNoteDialogProps) {
  const { t } = useTranslation("schema");
  const formSchema = createFormSchema(t("note.textRequired"));
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { text: initialText || "" },
  });

  useEffect(() => {
    // Keep form in sync when opening for different notes
    form.reset({ text: initialText || "" });
  }, [initialText, form]);

  function onSubmit(values: FormValues) {
    onUpdateNote(values.text);
    onOpenChange(false);
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("note.edit.title")}</DialogTitle>
          <DialogDescription>{t("note.edit.description")}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
            <FormField
              control={form.control}
              name="text"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("note.textLabel")}</FormLabel>
                  <FormControl>
                    <Textarea placeholder={t("note.textPlaceholder")} className="min-h-[40vh] resize-y text-base leading-relaxed" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="submit">{t("note.edit.submit")}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}