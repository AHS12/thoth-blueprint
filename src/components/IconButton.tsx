import { Button, type ButtonProps } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { forwardRef, type ReactNode } from "react";

interface IconButtonProps extends Omit<ButtonProps, "children"> {
  /** What the button does: the accessible name and the tooltip text. */
  label: string;
  children: ReactNode;
  /** Tooltip side; defaults to top. */
  side?: "top" | "right" | "bottom" | "left";
  /** Extra tooltip text, such as a keyboard shortcut. */
  hint?: string;
}

/**
 * An icon-only button with an accessible name and a tooltip, so its purpose
 * isn't left to the icon alone.
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, children, side = "top", hint, size = "icon", ...props }, ref) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button ref={ref} size={size} aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {hint ? <span className="ml-2 text-muted-foreground">{hint}</span> : null}
      </TooltipContent>
    </Tooltip>
  ),
);
IconButton.displayName = "IconButton";
