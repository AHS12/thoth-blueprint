import { mongoDiagramToFirestore, sqlDiagramToFirestore, sqlDiagramToMongo } from "@/lib/document/transforms";
import { type DatabaseType, type Diagram } from "@/lib/types";
import { convertSqlDiagram, listTypeChanges } from "./sqlToSql";
import { type ConversionResult, type SqlDialect } from "./types";

export type { ConversionResult, ConversionWarningCode, TypeNote } from "./types";

const SQL_DIALECTS: readonly SqlDialect[] = ["mysql", "postgres", "sqlite", "mssql"];

function isSqlDialect(dbType: DatabaseType): dbType is SqlDialect {
  return (SQL_DIALECTS as readonly DatabaseType[]).includes(dbType);
}

/** The databases a diagram can be converted to; empty when there are none. */
export function conversionTargets(dbType: DatabaseType): DatabaseType[] {
  if (isSqlDialect(dbType)) return [...SQL_DIALECTS.filter((d) => d !== dbType), "mongodb", "firestore"];
  return dbType === "mongodb" ? ["firestore"] : [];
}

/** Builds the converted copy without saving anything, so it can be reviewed first. */
export function convertDiagram(diagram: Diagram, target: DatabaseType): ConversionResult {
  if (!conversionTargets(diagram.dbType).includes(target)) {
    throw new Error(`Can't convert ${diagram.dbType} to ${target}`);
  }
  if (isSqlDialect(diagram.dbType) && isSqlDialect(target)) return convertSqlDiagram(diagram, diagram.dbType, target);
  const { data, references, notes } =
    diagram.dbType === "mongodb" ? mongoDiagramToFirestore(diagram) : target === "mongodb" ? sqlDiagramToMongo(diagram) : sqlDiagramToFirestore(diagram);
  return {
    data,
    tables: data.nodes.length,
    relationships: references,
    typeChanges: listTypeChanges(diagram.data.nodes, data.nodes),
    warnings: [],
    notes,
  };
}
