import { type DatabaseType } from "@/lib/types";
import { FirestoreLogomarkIcon } from "./FirestoreLogomarkIcon";
import { MongoDBLogomarkIcon } from "./MongoDBLogomarkIcon";
import { MSSQLIcon } from "./MSSQLIcon";
import { MySQLIcon } from "./MySQLIcon";
import { PostgreSQLIcon } from "./PostgreSQLIcon";
import { SQLiteIcon } from "./SQLiteIcon";

interface DatabaseTypeIconProps {
  dbType: DatabaseType;
  className?: string;
}

export function DatabaseTypeIcon({ dbType, className = "h-4 w-auto" }: DatabaseTypeIconProps) {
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
    default:
      return null;
  }
}
