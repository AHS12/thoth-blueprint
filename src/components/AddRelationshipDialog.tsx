import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { DbRelationship, relationshipTypes } from "@/lib/constants";
import { type AppNode, type Column } from "@/lib/types";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowRight, Info } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import * as z from "zod";

interface AddRelationshipDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  nodes: AppNode[];
  onCreateRelationship: (values: FormValues) => void;
}

/** Built per render so the messages are in the current language. */
const createFormSchema = (t: TFunction<"schema">) =>
  z.object({
    sourceNodeId: z.string().min(1, t("addRelationship.errors.sourceTable")),
    sourceColumnId: z.string().min(1, t("addRelationship.errors.sourceColumn")),
    targetNodeId: z.string().min(1, t("addRelationship.errors.targetTable")),
    targetColumnId: z.string().min(1, t("addRelationship.errors.targetColumn")),
    relationshipType: z.string().min(1, t("addRelationship.errors.relationshipType")),
  });

type FormValues = z.infer<ReturnType<typeof createFormSchema>>;

export function AddRelationshipDialog({ isOpen, onOpenChange, nodes, onCreateRelationship }: AddRelationshipDialogProps) {
  const { t } = useTranslation("schema");
  const formSchema = createFormSchema(t);
  const cardinalityLabel = (value: string, fallback: string) => {
    switch (value) {
      case DbRelationship.ONE_TO_ONE: return t("cardinality.oneToOne");
      case DbRelationship.ONE_TO_MANY: return t("cardinality.oneToMany");
      case DbRelationship.MANY_TO_ONE: return t("cardinality.manyToOne");
      case DbRelationship.MANY_TO_MANY: return t("cardinality.manyToMany");
      default: return fallback;
    }
  };
  // Create a Map for O(1) node lookups
  const nodesMap = useMemo(() => {
    const map = new Map<string, AppNode>();
    nodes.forEach(node => map.set(node.id, node));
    return map;
  }, [nodes]);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      sourceNodeId: "",
      sourceColumnId: "",
      targetNodeId: "",
      targetColumnId: "",
      relationshipType: relationshipTypes[1]?.value || '', // Default to One-to-Many
    },
  });

  const sourceNodeId = form.watch("sourceNodeId");
  const targetNodeId = form.watch("targetNodeId");

  const sourceColumns = useMemo(() => {
    return nodesMap.get(sourceNodeId)?.data.columns || [];
  }, [nodesMap, sourceNodeId]);

  const targetColumns = useMemo(() => {
    return nodesMap.get(targetNodeId)?.data.columns || [];
  }, [nodesMap, targetNodeId]);

  // Reset column selections when table changes
  useEffect(() => {
    form.resetField("sourceColumnId");
  }, [sourceNodeId, form]);

  useEffect(() => {
    form.resetField("targetColumnId");
  }, [targetNodeId, form]);

  function onSubmit(values: FormValues) {
    onCreateRelationship(values);
    onOpenChange(false);
    form.reset();
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="md:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("addRelationship.title")}</DialogTitle>
          <DialogDescription>
            {t("addRelationship.description")}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto pe-2">
          <Alert>
            <Info className="h-4 w-4" />
            <AlertTitle>{t("addRelationship.proTipTitle")}</AlertTitle>
            <AlertDescription>
              {t("addRelationship.proTip")}
            </AlertDescription>
          </Alert>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 pt-4">
              <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-start gap-4">
                {/* Source Selection */}
                <div className="space-y-4 p-4 border rounded-lg">
                  <h4 className="font-semibold text-center">{t("addRelationship.source")}</h4>
                  <FormField
                    control={form.control}
                    name="sourceNodeId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("addRelationship.sourceTable")}</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={t("addRelationship.selectTable")} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {nodes.filter(n => n.id !== targetNodeId).map(node => (
                              <SelectItem key={node.id} value={node.id}>{node.data.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="sourceColumnId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("addRelationship.sourceColumn")}</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value} disabled={!sourceNodeId}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={t("addRelationship.selectColumn")} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {sourceColumns.map((col: Column) => (
                              <SelectItem key={col.id} value={col.id}>{col.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="flex items-center justify-center h-full py-4 md:py-0 md:pt-16">
                  <ArrowRight className="rtl:-scale-x-100 h-8 w-8 text-muted-foreground hidden md:block" />
                  <ArrowDown className="h-8 w-8 text-muted-foreground md:hidden" />
                </div>

                {/* Target Selection */}
                <div className="space-y-4 p-4 border rounded-lg">
                  <h4 className="font-semibold text-center">{t("addRelationship.target")}</h4>
                  <FormField
                    control={form.control}
                    name="targetNodeId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("addRelationship.targetTable")}</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={t("addRelationship.selectTable")} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {nodes.filter(n => n.id !== sourceNodeId).map(node => (
                              <SelectItem key={node.id} value={node.id}>{node.data.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="targetColumnId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("addRelationship.targetColumn")}</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value} disabled={!targetNodeId}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={t("addRelationship.selectColumn")} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {targetColumns.map((col: Column) => (
                              <SelectItem key={col.id} value={col.id}>{col.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              <Separator />

              <div className="max-w-sm mx-auto">
                <FormField
                  control={form.control}
                  name="relationshipType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("addRelationship.relationshipType")}</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t("addRelationship.selectRelationshipType")} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {relationshipTypes.map(type => (
                            <SelectItem key={type.value} value={type.value}>{cardinalityLabel(type.value, type.label)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <DialogFooter>
                <Button type="submit">{t("addRelationship.create")}</Button>
              </DialogFooter>
            </form>
          </Form>
        </div>
      </DialogContent>
    </Dialog>
  );
}