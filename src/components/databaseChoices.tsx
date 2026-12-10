import { FirestoreIcon } from "@/components/icons/FirestoreIcon";
import { MongoDBIcon } from "@/components/icons/MongoDBIcon";
import { MSSQLIcon } from "@/components/icons/MSSQLIcon";
import { MySQLIcon } from "@/components/icons/MySQLIcon";
import { PocketBaseIcon, SupabaseIcon } from "@/components/icons/PlatformIcons";
import { PostgreSQLIcon } from "@/components/icons/PostgreSQLIcon";
import { SQLiteIcon } from "@/components/icons/SQLiteIcon";
import { i18n } from "@/i18n";
import { type DatabaseType, type DiagramPlatform } from "@/lib/types";
import type React from "react";

/** A card in the Create and Import dialogs: a dialect, or a platform built on one. */
export type DatabaseChoiceKey = DatabaseType | "supabase";

export interface DatabaseChoice {
  key: DatabaseChoiceKey;
  label: string;
  dbType: DatabaseType;
  platform?: DiagramPlatform;
  /** Translated at each read, so it follows the interface language. */
  readonly description: string;
  icon: React.ReactNode;
}

/** The one-line description under a database's name. The names themselves stay as written. */
function describe(key: DatabaseChoiceKey): string {
  return i18n.t(`gallery:databases.${key}`);
}

export const DATABASE_CHOICE_KEYS = ["mysql", "postgres", "sqlite", "mssql", "mongodb", "firestore", "pocketbase", "supabase"] as const;

export const DATABASE_CHOICES: readonly DatabaseChoice[] = [
  { key: "mysql", label: "MySQL", dbType: "mysql", get description() { return describe("mysql"); }, icon: <MySQLIcon className="h-6" /> },
  { key: "postgres", label: "PostgreSQL", dbType: "postgres", get description() { return describe("postgres"); }, icon: <PostgreSQLIcon className="h-6" /> },
  { key: "sqlite", label: "SQLite", dbType: "sqlite", get description() { return describe("sqlite"); }, icon: <SQLiteIcon className="h-6" /> },
  { key: "mssql", label: "SQL Server", dbType: "mssql", get description() { return describe("mssql"); }, icon: <MSSQLIcon className="h-6" /> },
  { key: "mongodb", label: "MongoDB", dbType: "mongodb", get description() { return describe("mongodb"); }, icon: <MongoDBIcon className="h-6" /> },
  { key: "firestore", label: "Firestore", dbType: "firestore", get description() { return describe("firestore"); }, icon: <FirestoreIcon className="h-6" /> },
  { key: "supabase", label: "Supabase", dbType: "postgres", platform: "supabase", get description() { return describe("supabase"); }, icon: <SupabaseIcon className="h-6" /> },
  { key: "pocketbase", label: "PocketBase", dbType: "pocketbase", get description() { return describe("pocketbase"); }, icon: <PocketBaseIcon className="h-6" /> },
];

export function databaseChoice(key: DatabaseChoiceKey): DatabaseChoice {
  return DATABASE_CHOICES.find((c) => c.key === key) ?? DATABASE_CHOICES[0]!;
}
