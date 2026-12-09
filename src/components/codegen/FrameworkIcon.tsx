import { DjangoIcon } from "@/components/icons/DjangoIcon";
import { LaravelIcon } from "@/components/icons/LaravelIcon";
import { TypeOrmIcon } from "@/components/icons/TypeOrmIcon";
import { cn } from "@/lib/utils";

/** Monogram badges for frameworks without a bundled logo. */
const MONOGRAMS: Record<string, { text: string; className: string }> = {
  doctrine: { text: "Dc", className: "bg-orange-600 text-white" },
  drizzle: { text: "Dz", className: "bg-lime-400 text-black" },
  mikroorm: { text: "Mk", className: "bg-sky-600 text-white" },
  adonis: { text: "Ad", className: "bg-indigo-600 text-white" },
  gorm: { text: "Go", className: "bg-cyan-600 text-white" },
  goravel: { text: "Gv", className: "bg-teal-600 text-white" },
  "laravel-go": { text: "LG", className: "bg-red-600 text-white" },
  "laravel-rust": { text: "LR", className: "bg-red-700 text-white" },
  // Document databases
  mongoose: { text: "Mg", className: "bg-red-900 text-white" },
  "prisma-mongodb": { text: "Pr", className: "bg-slate-800 text-white" },
  "laravel-mongodb": { text: "LM", className: "bg-green-700 text-white" },
  "doctrine-odm": { text: "DO", className: "bg-orange-700 text-white" },
  "mikroorm-mongodb": { text: "Mk", className: "bg-green-700 text-white" },
  "go-mongodb": { text: "Go", className: "bg-green-700 text-white" },
  "firestore-ts": { text: "TS", className: "bg-amber-500 text-black" },
  "firestore-flutter": { text: "Fl", className: "bg-amber-500 text-black" },
  "firestore-kotlin": { text: "Kt", className: "bg-amber-500 text-black" },
  "firestore-swift": { text: "Sw", className: "bg-amber-500 text-black" },
  "firestore-python": { text: "Py", className: "bg-amber-500 text-black" },
};

export function FrameworkIcon({ id, className }: { id: string; className?: string }) {
  const size = cn("h-6 w-6 shrink-0", className);
  if (id === "laravel") return <LaravelIcon className={cn(size, "text-red-500")} />;
  if (id === "typeorm") return <TypeOrmIcon className={cn(size, "text-orange-500")} />;
  if (id === "django") return <DjangoIcon className={cn(size, "text-green-600")} />;
  const mono = MONOGRAMS[id] ?? { text: id.slice(0, 2).toUpperCase(), className: "bg-muted text-foreground" };
  return (
    <span
      aria-hidden
      className={cn(
        size,
        "inline-flex items-center justify-center rounded-md text-[0.6rem] font-bold leading-none",
        mono.className
      )}
    >
      {mono.text}
    </span>
  );
}
