import { type DatabaseType, type DiagramPlatform } from "@/lib/types";
import { PocketBaseIcon, SupabaseIcon } from "./PlatformIcons";
import { FirestoreLogomarkIcon } from "./FirestoreLogomarkIcon";
import { MongoDBLogomarkIcon } from "./MongoDBLogomarkIcon";
import { MSSQLIcon } from "./MSSQLIcon";
import { MySQLIcon } from "./MySQLIcon";
import { PostgreSQLIcon } from "./PostgreSQLIcon";
import { SQLiteIcon } from "./SQLiteIcon";

interface DatabaseTypeIconProps {
  dbType: DatabaseType;
  /** A platform on top of the dialect (Supabase on PostgreSQL) shows its own icon. */
  platform?: DiagramPlatform | undefined;
  className?: string;
}

export function DatabaseTypeIcon({ dbType, platform, className = "h-4 w-auto" }: DatabaseTypeIconProps) {
  if (platform === "supabase") return <SupabaseIcon className={className} />;
  switch (dbType) {
    case "mysql":
      return <MySQLIcon className={className} />;
    case "postgres":
      return <PostgreSQLIcon className={className} />;
    case "sqlite":
      return <SQLiteIcon className={className} />;
    case "mssql":
      return <MSSQLIcon className={className} />;
    case "mongodb":
      // The wordmark is too wide next to the "MongoDB" label; the leaf reads like the other dialect logos.
      return <MongoDBLogomarkIcon className={className} />;
    case "firestore":
      return <FirestoreLogomarkIcon className={className} />;
    case "pocketbase":
      return <PocketBaseIcon className={className} />;
    default:
      return null;
  }
}
