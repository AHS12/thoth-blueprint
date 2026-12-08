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
  const noun = entityLabel.toLowerCase();
  const formSchema = z.object({
    name: z.string().min(1, `${entityLabel} name is required`).regex(/^[a-zA-Z0-9_]+$/, "Name can only contain letters, numbers, and underscores").refine(
      (name) => !existingTableNames.includes(name),
      {
        message: `A ${noun} with this name already exists in this diagram.`,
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
          <DialogTitle>Create New {entityLabel}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{entityLabel} Name</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g., users" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="submit">Create {entityLabel}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}