import { FirestoreIcon } from "@/components/icons/FirestoreIcon";
import { MongoDBIcon } from "@/components/icons/MongoDBIcon";
import { MSSQLIcon } from "@/components/icons/MSSQLIcon";
import { MySQLIcon } from "@/components/icons/MySQLIcon";
import { PocketBaseIcon, SupabaseIcon } from "@/components/icons/PlatformIcons";
import { PostgreSQLIcon } from "@/components/icons/PostgreSQLIcon";
import { SQLiteIcon } from "@/components/icons/SQLiteIcon";
import { DB_DESCRIPTIONS } from "@/lib/db-types";
import { type DatabaseType, type DiagramPlatform } from "@/lib/types";
import type React from "react";

/** A card in the Create and Import dialogs: a dialect, or a platform built on one. */
export type DatabaseChoiceKey = DatabaseType | "supabase";

export interface DatabaseChoice {
  key: DatabaseChoiceKey;
  label: string;
  dbType: DatabaseType;
  platform?: DiagramPlatform;
  description: string;
  icon: React.ReactNode;
}

export const DATABASE_CHOICE_KEYS = ["mysql", "postgres", "sqlite", "mssql", "mongodb", "firestore", "pocketbase", "supabase"] as const;

export const DATABASE_CHOICES: readonly DatabaseChoice[] = [
  { key: "mysql", label: "MySQL", dbType: "mysql", description: DB_DESCRIPTIONS.mysql, icon: <MySQLIcon className="h-6" /> },
  { key: "postgres", label: "PostgreSQL", dbType: "postgres", description: DB_DESCRIPTIONS.postgres, icon: <PostgreSQLIcon className="h-6" /> },
  { key: "sqlite", label: "SQLite", dbType: "sqlite", description: DB_DESCRIPTIONS.sqlite, icon: <SQLiteIcon className="h-6" /> },
  { key: "mssql", label: "SQL Server", dbType: "mssql", description: DB_DESCRIPTIONS.mssql, icon: <MSSQLIcon className="h-6" /> },
  { key: "mongodb", label: "MongoDB", dbType: "mongodb", description: DB_DESCRIPTIONS.mongodb, icon: <MongoDBIcon className="h-6" /> },
  { key: "firestore", label: "Firestore", dbType: "firestore", description: DB_DESCRIPTIONS.firestore, icon: <FirestoreIcon className="h-6" /> },
  { key: "supabase", label: "Supabase", dbType: "postgres", platform: "supabase", description: "PostgreSQL with RLS and policies", icon: <SupabaseIcon className="h-6" /> },
  { key: "pocketbase", label: "PocketBase", dbType: "pocketbase", description: DB_DESCRIPTIONS.pocketbase, icon: <PocketBaseIcon className="h-6" /> },
];

export function databaseChoice(key: DatabaseChoiceKey): DatabaseChoice {
  return DATABASE_CHOICES.find((c) => c.key === key) ?? DATABASE_CHOICES[0]!;
}
