import { Bot, Code2, Database, ShieldCheck } from "lucide-react";

/** What sets the app apart, for people who haven't made a diagram yet. */
export const FEATURES = [
  {
    icon: Database,
    title: "8 databases",
    description: "MySQL, PostgreSQL, SQLite, SQL Server, MongoDB, Firestore, Supabase and PocketBase.",
  },
  {
    icon: Code2,
    title: "Code for your framework",
    description: "SQL, DBML and models or migrations for Laravel, Prisma, Drizzle, Django, GORM and more.",
  },
  {
    icon: Bot,
    title: "AI assistant, your way",
    description: "Describe a change and review it first. Your own key, or a local model.",
  },
  {
    icon: ShieldCheck,
    title: "Unlimited and private",
    description: "As many diagrams as you like, no account. They stay in your browser and work offline.",
  },
] as const;

export const Features = () => (
  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
    {FEATURES.map(({ icon: Icon, title, description }) => (
      <div key={title} className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-card/30 p-3 text-left">
        <div className="shrink-0 rounded-full bg-muted p-1.5">
          <Icon className="h-4 w-4 text-primary" aria-hidden />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{description}</p>
        </div>
      </div>
    ))}
  </div>
);
