import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { type KeyboardEvent, type ReactNode } from "react";

/**
 * A group of cards where one is chosen, with radio-group semantics: Tab
 * reaches the group, arrow keys move the choice, Enter / Space choose.
 */
export function SelectableCardGroup({
  label,
  className,
  children,
}: {
  /** Accessible name of the group, e.g. "Database type". */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const radios = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([aria-disabled="true"])'));
    if (radios.length === 0) return;
    const current = radios.indexOf(document.activeElement as HTMLElement);
    let next = current;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = radios.length - 1;
    else if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (current + 1) % radios.length;
    else next = (current - 1 + radios.length) % radios.length;
    event.preventDefault();
    const target = radios[next];
    target?.focus();
    target?.click();
  };
  return (
    <div role="radiogroup" aria-label={label} className={className} onKeyDown={onKeyDown}>
      {children}
    </div>
  );
}

export function SelectableCard({
  selected,
  onSelect,
  disabled = false,
  tabbable,
  className,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  disabled?: boolean;
  /**
   * Whether Tab stops on this card. Defaults to the selected card; pass true on
   * the first card when nothing is selected yet so the group is reachable.
   */
  tabbable?: boolean | undefined;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card
      role="radio"
      aria-checked={selected}
      aria-disabled={disabled || undefined}
      tabIndex={(tabbable ?? selected) && !disabled ? 0 : -1}
      onClick={() => !disabled && onSelect()}
      onKeyDown={(event) => {
        if (disabled) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "cursor-pointer transition border outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        selected ? "border-primary ring-1 ring-primary" : "hover:border-primary/40",
        disabled && "cursor-not-allowed opacity-50 hover:border-border",
        className,
      )}
    >
      {children}
    </Card>
  );
}
