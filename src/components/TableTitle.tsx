import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import React, { useEffect, useRef, useState } from "react";

export type TableTitleVariant = "canvas" | "sidebar";

export interface TableTitleProps {
  label: string;
  variant: TableTitleVariant;
  as?: "span" | "h3";
  className?: string;
  onDoubleClick?: React.MouseEventHandler<HTMLElement> | undefined;
}

export const TableTitle = React.forwardRef<HTMLElement, TableTitleProps>(
  ({ label, variant, as = "span", className, onDoubleClick }, forwardedRef) => {
    const innerRef = useRef<HTMLElement | null>(null);
    const [isOverflowing, setIsOverflowing] = useState(false);

    useEffect(() => {
      const el = innerRef.current;
      if (!el) return;
      const check = () => {
        if (variant === "canvas") {
          setIsOverflowing(el.scrollHeight > el.clientHeight + 1);
        } else {
          setIsOverflowing(
            el.scrollWidth > el.clientWidth + 1 ||
              el.scrollHeight > el.clientHeight + 1
          );
        }
      };
      check();
      const observer =
        typeof ResizeObserver !== "undefined"
          ? new ResizeObserver(check)
          : null;
      if (observer) observer.observe(el);
      return () => observer?.disconnect();
    }, [label, variant]);

    const setRefs = (node: HTMLElement | null) => {
      innerRef.current = node;
      if (typeof forwardedRef === "function") {
        forwardedRef(node);
      } else if (forwardedRef) {
        (forwardedRef as React.MutableRefObject<HTMLElement | null>).current =
          node;
      }
    };

    const baseClasses =
      "block min-w-0 break-words text-ellipsis overflow-hidden";
    const variantClasses =
      variant === "canvas"
        ? "text-sm text-center font-semibold leading-tight line-clamp-2"
        : "truncate whitespace-nowrap";

    const classes = cn(baseClasses, variantClasses, className);

    const content =
      as === "h3" ? (
        <h3
          ref={setRefs as React.Ref<HTMLHeadingElement>}
          className={classes}
          dir="auto"
          onDoubleClick={onDoubleClick}
        >
          {label}
        </h3>
      ) : (
        <span
          ref={setRefs as React.Ref<HTMLSpanElement>}
          className={classes}
          dir="auto"
          onDoubleClick={onDoubleClick}
        >
          {label}
        </span>
      );

    if (!isOverflowing) return content;

    return (
      <Tooltip delayDuration={200}>
        <TooltipTrigger asChild>{content}</TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    );
  }
);
TableTitle.displayName = "TableTitle";
