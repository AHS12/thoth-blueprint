import { SelectableCard, SelectableCardGroup } from "@/components/SelectableCard";
import { DATABASE_CHOICES, type DatabaseChoice, type DatabaseChoiceKey } from "@/components/databaseChoices";
import { CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * The grid of database cards. The Create, Import and Convert dialogs all ask for a database,
 * so they show the same cards in the same layout.
 */
export function DatabasePicker({
  label,
  value,
  onChange,
  choices = DATABASE_CHOICES,
}: {
  /** Accessible name of the group. */
  label: string;
  value: DatabaseChoiceKey | undefined;
  onChange: (key: DatabaseChoiceKey) => void;
  /** The databases on offer; all of them by default. */
  choices?: readonly DatabaseChoice[];
}) {
  return (
    <SelectableCardGroup label={label} className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {choices.map((db, i) => {
        const selected = value === db.key;
        return (
          <SelectableCard key={db.key} selected={selected} tabbable={selected || (!value && i === 0)} onSelect={() => onChange(db.key)}>
            <CardHeader className="flex items-center gap-3 py-3 md:flex-col md:items-start md:gap-2">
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
  );
}
