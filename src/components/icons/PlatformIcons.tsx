import { Zap } from "lucide-react";
import PocketBaseLogo from "./PocketBase-Logo.svg";
import { cn } from "@/lib/utils";

interface PlatformIconProps {
  className?: string;
}

/** The PocketBase logo, for the database cards and diagram lists. */
export function PocketBaseIcon({ className = "h-6 w-auto" }: PlatformIconProps) {
  return <img src={PocketBaseLogo} alt="PocketBase" className={className} />;
}

/** Supabase, for the database cards and diagram lists (a plain glyph, not the brand logo). */
export function SupabaseIcon({ className = "h-6 w-auto" }: PlatformIconProps) {
  return (
    <span
      role="img"
      aria-label="Supabase"
      className={cn("inline-flex aspect-square items-center justify-center rounded-[22%] bg-[#3ECF8E] text-white", className)}
    >
      <Zap className="h-[62%] w-[62%]" strokeWidth={2.25} fill="currentColor" />
    </span>
  );
}
