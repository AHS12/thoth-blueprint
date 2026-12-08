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
import { MySQLIcon } from "@/components/icons/MySQLIcon";
import { PostgreSQLIcon } from "@/components/icons/PostgreSQLIcon";
import { FirestoreIcon } from "@/components/icons/FirestoreIcon";
import { MongoDBIcon } from "@/components/icons/MongoDBIcon";
import { MSSQLIcon } from "@/components/icons/MSSQLIcon";
import { SQLiteIcon } from "@/components/icons/SQLiteIcon";
import { type DatabaseType } from "@/lib/types";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

/** One line per database on the selection cards. */
export const DB_DESCRIPTIONS: Record<DatabaseType, string> = {
  mysql: "Relational: tables and foreign keys",
  postgres: "Relational, with schemas",
  sqlite: "Relational, in a single file",
  mssql: "Relational: T-SQL",
  mongodb: "Documents with embeds and references",
  firestore: "Documents with subcollections",
};

interface CreateDiagramDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onCreateDiagram: (values: { name: string; dbType: DatabaseType }) => void;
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
    dbType: z.enum(["mysql", "postgres", "sqlite", "mssql", "mongodb", "firestore"]),
  });

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      dbType: "mysql",
    },
  });

  function onSubmit(values: z.infer<typeof formSchema>) {
    onCreateDiagram({ name: values.name, dbType: values.dbType as DatabaseType });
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
                    {dbOptions.map((db, i) => {
                      const selected = field.value === db.key;
                      return (
                        <SelectableCard
                          key={db.key}
                          selected={selected}
                          tabbable={selected || (!field.value && i === 0)}
                          onSelect={() => field.onChange(db.key)}
                        >
                          <CardHeader className="flex items-center gap-3 py-3">
                            {db.component}
                            <div>
                              <CardTitle className="text-base">{db.label}</CardTitle>
                              <CardDescription className="text-xs">{DB_DESCRIPTIONS[db.key]}</CardDescription>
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
  const dbOptions: { key: DatabaseType; label: string; component: React.ReactNode }[] = [
    { key: "mysql", label: "MySQL", component: <MySQLIcon className="h-6" /> },
    { key: "postgres", label: "PostgreSQL", component: <PostgreSQLIcon className="h-6" /> },
    { key: "sqlite", label: "SQLite", component: <SQLiteIcon className="h-6" /> },
    { key: "mssql", label: "SQL Server", component: <MSSQLIcon className="h-6" /> },
    { key: "mongodb", label: "MongoDB", component: <MongoDBIcon className="h-6" /> },
    { key: "firestore", label: "Firestore", component: <FirestoreIcon className="h-6" /> },
  ];
