import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getDialect } from "@/lib/dialects";
import { type DatabaseType, ElementType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { GitCommitHorizontal, LucideProps, SquareDashed, StickyNote, Table } from "lucide-react";
import { useTranslation } from "react-i18next";

interface AddElementDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onSelect: (elementType: ElementType) => void;
  tableCount: number;
  /** Diagram dialect: sets "Table"/"Collection" and hides Relationship where fields own references. */
  dbType?: DatabaseType | undefined;
}

interface Element {
  type: ElementType;
  title: string;
  description: string;
  icon: React.ForwardRefExoticComponent<Omit<LucideProps, "ref"> & React.RefAttributes<SVGSVGElement>>;
  disabled: boolean;
}

export function AddElementDialog({ isOpen, onOpenChange, onSelect, tableCount, dbType }: AddElementDialogProps) {
  const { t } = useTranslation("schema");
  const dialect = getDialect(dbType);
  const isCollection = dialect.entityNoun === "collection";
  const allElements: Element[] = [
    {
      type: 'table',
      title: isCollection ? t("addElement.table.title.collection") : t("addElement.table.title.table"),
      description: isCollection ? t("addElement.table.description.collection") : t("addElement.table.description.table"),
      icon: Table,
      disabled: false,
    },
    {
      type: 'relationship',
      title: t("addElement.relationship.title"),
      description: t("addElement.relationship.description"),
      icon: GitCommitHorizontal,
      disabled: tableCount < 2,
    },
    {
      type: 'note',
      title: t("addElement.note.title"),
      description: t("addElement.note.description"),
      icon: StickyNote,
      disabled: false,
    },
    {
      type: 'zone',
      title: t("addElement.zone.title"),
      description: isCollection ? t("addElement.zone.description.collection") : t("addElement.zone.description.table"),
      icon: SquareDashed,
      disabled: false,
    },
  ];
  const elements = allElements.filter((element) => element.type !== "relationship" || dialect.manualRelationships);

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("addElement.title")}</DialogTitle>
          <DialogDescription>{t("addElement.description")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-4">
          {elements.map((element) => (
            <Card
              key={element.type}
              role="button"
              tabIndex={element.disabled ? -1 : 0}
              aria-disabled={element.disabled || undefined}
              onClick={() => !element.disabled && onSelect(element.type)}
              onKeyDown={(event) => {
                if (element.disabled || (event.key !== "Enter" && event.key !== " ")) return;
                event.preventDefault();
                onSelect(element.type);
              }}
              className={cn(
                "cursor-pointer transition-all hover:border-primary hover:shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-ring",
                element.disabled && "cursor-not-allowed opacity-50 hover:border-border hover:shadow-none"
              )}
            >
              <CardHeader className="flex flex-row items-center gap-4 p-4">
                <div className="p-3 bg-muted rounded-lg">
                  <element.icon className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-base">{element.title}</CardTitle>
                  <CardDescription className="text-xs">{element.description}</CardDescription>
                </div>
              </CardHeader>
            </Card>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}