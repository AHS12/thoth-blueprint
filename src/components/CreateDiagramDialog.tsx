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
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

interface CreateDiagramDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onCreateDiagram: (values: { name: string; dbType: DatabaseType; platform?: DiagramPlatform | undefined }) => void;
  existingDiagramNames: string[];
}

export function CreateDiagramDialog({ isOpen, onOpenChange, onCreateDiagram, existingDiagramNames }: CreateDiagramDialogProps) {
  const formSchema = z.object({
    name: z.string().min(1, "Diagram name is required").refine(
      (name) => !existingDiagramNames.includes(name),
      {
        message: "A diagram with this name already exists.",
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
    onCreateDiagram({ name: values.name, dbType: choice.dbType, platform: choice.platform });
    onOpenChange(false);
    form.reset();
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Create New Diagram</DialogTitle>
          <DialogDescription>
            Give your new diagram a name and select the database type.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Diagram Name</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g., E-commerce Schema" {...field} />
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
                  <FormLabel>Database Type</FormLabel>
                  <SelectableCardGroup label="Database type" className="grid grid-cols-2 gap-3">
                    {DATABASE_CHOICES.map((db, i) => {
                      const selected = field.value === db.key;
                      return (
                        <SelectableCard
                          key={db.key}
                          selected={selected}
                          tabbable={selected || (!field.value && i === 0)}
                          onSelect={() => field.onChange(db.key)}
                        >
                          <CardHeader className="flex items-center gap-3 py-3">
                            {db.icon}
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
            <DialogFooter>
              <Button type="submit">Create diagram</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
