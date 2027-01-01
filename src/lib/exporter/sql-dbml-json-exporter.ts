import { dbTypeDisplay } from "@/lib/db-types";
import { exporter } from "@dbml/core";
import { type AppNode, type Column, type Diagram, type Index } from "../types";
import { DbRelationship } from "../constants";
import { exportToSqlite } from "./sqlite-sql-exporter";

interface ExportOptions {
  exportForeignKeyConstraint?: boolean;
}

/** `forSql`: the DBML is only a step towards SQL, so it may hold SQL that would not import back as DBML. */
type DbmlOptions = ExportOptions & { forSql?: boolean };

// --- SQL Server helpers -----------------------------------------------------

const MSSQL_LENGTH_TYPES = ["CHAR", "VARCHAR", "NCHAR", "NVARCHAR", "BINARY", "VARBINARY"];
const MSSQL_PRECISION_TYPES = ["DATETIME2", "DATETIMEOFFSET", "TIME", "FLOAT"];
const MSSQL_NILADIC_DEFAULTS = /^(CURRENT_TIMESTAMP|CURRENT_USER|SESSION_USER|SYSTEM_USER|USER|NULL)$/i;

// The SQL Server exporter wraps names in [brackets] without escaping them
let escapeClosingBrackets = false;

const dbmlIdentifier = (name: string): string => {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return name;
  const cleaned = name.replace(/"/g, "");
  return `"${escapeClosingBrackets ? cleaned.replace(/]/g, "]]") : cleaned}"`;
};

const escapeDbmlString = (value: string): string =>
  value.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\r?\n/g, " ");

/** For a '''block''', which may span lines. */
const escapeDbmlBlock = (value: string): string => value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

/** MySQL reads backslashes in a string as escapes, and its exporter only doubles the quotes. */
const escapeMysqlComment = (value: string): string =>
  value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n");

/** The DBML importer reads escaped backslashes only inside a block. */
const columnNote = (comment: string): string =>
  comment.includes("\\")
    ? `'''${escapeDbmlBlock(comment.replace(/\r?\n/g, " "))}'''`
    : `'${escapeDbmlString(comment)}'`;

const mssqlTableName = (node: AppNode): string => {
  const schema = typeof node.data.schema === "string" ? node.data.schema : "";
  const label = dbmlIdentifier(node.data.label);
  return schema && schema.toLowerCase() !== "dbo"
    ? `${dbmlIdentifier(schema)}.${label}`
    : label;
};

const isMssqlComputedColumn = (col: Column): boolean =>
  !!col.isGenerated && !!col.generatedExpression;

const mssqlColumnType = (col: Column): string => {
  const upperType = col.type.toUpperCase();
  if (isMssqlComputedColumn(col)) {
    // T-SQL computed columns have no declared type: [Total] AS ([Qty] * [Price]) PERSISTED
    const expression = (col.generatedExpression ?? "").replace(/"/g, "").replace(/\r?\n/g, " ");
    return `"AS (${expression})${col.generatedType === "STORED" ? " PERSISTED" : ""}"`;
  }
  if (MSSQL_LENGTH_TYPES.includes(upperType)) {
    // A bare VARCHAR / NVARCHAR column is only 1 character wide in SQL Server
    const defaultLength = upperType.includes("VAR") ? 255 : 1;
    return `${col.type}(${col.length || defaultLength})`;
  }
  if (upperType === "DECIMAL" || upperType === "NUMERIC") {
    return col.precision
      ? `${col.type}(${col.precision}, ${col.scale ?? 0})`
      : `${col.type}(10, 2)`;
  }
  if (MSSQL_PRECISION_TYPES.includes(upperType) && col.precision) {
    return `${col.type}(${col.precision})`;
  }
  return col.type;
};

const mssqlDefaultSetting = (value: NonNullable<Column["defaultValue"]>): string => {
  if (typeof value === "boolean") return `default: ${value ? 1 : 0}`;
  if (typeof value === "number") return `default: ${value}`;
  const trimmed = value.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return `default: ${trimmed}`;
  // Function calls and niladic functions must not be quoted as string literals
  if (
    (/^[A-Za-z_][\w.]*\s*\(.*\)$/s.test(trimmed) ||
      /^NEXT\s+VALUE\s+FOR\b/i.test(trimmed) ||
      MSSQL_NILADIC_DEFAULTS.test(trimmed)) &&
    !trimmed.includes("`")
  ) {
    return `default: \`${trimmed.replace(/\s*\r?\n\s*/g, " ")}\``;
  }
  // The SQL Server exporter does not escape quotes, and DBML values cannot span lines,
  // so emit such strings as an expression: N'line one' + CHAR(10) + N'it''s line two'
  if ((trimmed.includes("'") || /[\r\n]/.test(trimmed)) && !trimmed.includes("`")) {
    const literal = trimmed
      .split(/\r?\n/)
      .map((line) => `N'${line.replace(/'/g, "''")}'`)
      .join(" + CHAR(10) + ");
    return `default: \`${literal}\``;
  }
  return `default: '${escapeDbmlString(value)}'`;
};

const MSSQL_REF_ACTIONS: Record<string, string> = {
  CASCADE: "cascade",
  "SET NULL": "set null",
  "SET DEFAULT": "set default",
  "NO ACTION": "no action",
  // SQL Server has no RESTRICT; NO ACTION is its equivalent
  RESTRICT: "no action",
};

const mssqlRefSettings = (onDeleteRaw?: string, onUpdateRaw?: string): string => {
  const settings: string[] = [];
  const onDelete = MSSQL_REF_ACTIONS[(onDeleteRaw ?? "").toUpperCase()];
  const onUpdate = MSSQL_REF_ACTIONS[(onUpdateRaw ?? "").toUpperCase()];
  if (onDelete) settings.push(`delete: ${onDelete}`);
  if (onUpdate) settings.push(`update: ${onUpdate}`);
  return settings.length ? ` [${settings.join(", ")}]` : "";
};

// --- MySQL / PostgreSQL helpers ---------------------------------------------

const NILADIC_DEFAULTS =
  /^(CURRENT_TIMESTAMP|CURRENT_DATE|CURRENT_TIME|LOCALTIMESTAMP|LOCALTIME|CURRENT_USER|SESSION_USER)(\(\d*\))?$/i;

// MySQL gives these a default only when it is written as an expression: DEFAULT ('text')
const MYSQL_EXPRESSION_DEFAULT_TYPES = /^((TINY|MEDIUM|LONG)?(TEXT|BLOB)|JSON)$/i;

const defaultSetting = (value: NonNullable<Column["defaultValue"]>, col: Column, dbType: Diagram["dbType"], forSql: boolean): string => {
  const needsExpression = forSql && dbType === "mysql" && MYSQL_EXPRESSION_DEFAULT_TYPES.test(col.type.trim());
  if (!needsExpression && (typeof value === "boolean" || typeof value === "number")) return `default: ${value}`;
  const trimmed = String(value).trim();
  if (needsExpression && /^-?\d+(\.\d+)?$/.test(trimmed)) return `default: \`'${trimmed}'\``;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return `default: ${trimmed}`;
  if (/^null$/i.test(trimmed)) return "default: null";
  if (/^(true|false)$/i.test(trimmed) && /^(BOOL|BOOLEAN)$/i.test(col.type.trim())) {
    return `default: ${trimmed.toLowerCase()}`;
  }
  // Function calls, niladic functions and casts are expressions, not string literals
  if (
    (/^[A-Za-z_][\w.]*\s*\(.*\)$/s.test(trimmed) || NILADIC_DEFAULTS.test(trimmed) || /::/.test(trimmed)) &&
    !trimmed.includes("`")
  ) {
    return `default: \`${trimmed.replace(/\s*\r?\n\s*/g, " ")}\``;
  }
  // The exporters write a string's quotes as they are, which ends it early: 'it's'. An expression keeps them.
  if ((needsExpression || (forSql && trimmed.includes("'"))) && !/[`\\\r\n]/.test(trimmed)) {
    return `default: \`'${trimmed.replace(/'/g, "''")}'\``;
  }
  return `default: '${escapeDbmlString(trimmed)}'`;
};

const REF_ACTIONS: Record<string, string> = {
  CASCADE: "cascade",
  "SET NULL": "set null",
  "SET DEFAULT": "set default",
  "NO ACTION": "no action",
  RESTRICT: "restrict",
};

const refSettings = (onDeleteRaw?: string, onUpdateRaw?: string): string => {
  const settings: string[] = [];
  const onDelete = REF_ACTIONS[(onDeleteRaw ?? "").toUpperCase()];
  const onUpdate = REF_ACTIONS[(onUpdateRaw ?? "").toUpperCase()];
  if (onDelete) settings.push(`delete: ${onDelete}`);
  if (onUpdate) settings.push(`update: ${onUpdate}`);
  return settings.length ? ` [${settings.join(", ")}]` : "";
};

const diagramToDbml = (diagram: Diagram, options: DbmlOptions = {}): string => {
  const { edges } = diagram.data;
  // Platform-owned tables (Supabase's auth.users) are never exported, nor are references to them.
  const nodes = diagram.data.nodes.filter((n) => !n.data.isExternal);
  let tableDbml = "";
  const enumDefinitions = new Set<string>();
  const enumTypeMap = new Map<string, string>();
  const shouldExportFks =
    options.exportForeignKeyConstraint ?? true;
  const isMssql = diagram.dbType === "mssql";
  const commentText = (comment: string) =>
    options.forSql && diagram.dbType === "mysql" ? escapeMysqlComment(comment) : comment;

  // First pass: find all enums and prepare definitions
  nodes
    .filter((n) => !n.data.isDeleted && !n.data.isExternal)
    .forEach((node) => {
      node.data.columns.forEach((col: Column) => {
        if (col.type.toUpperCase() === "ENUM" && col.enumValues) {
          const enumTypeName = dbmlIdentifier(col.enumName || `${node.data.label}_${col.name}_enum`);
          // Use a unique key for the map, combining node and column IDs
          enumTypeMap.set(`${node.id}-${col.id}`, enumTypeName);

          const values = col.enumValues
            .split(",")
            .map((v) => v.trim())
            .filter((v) => v)
            .map((v) => `  "${v}"`)
            .join("\n");

          const enumDef = `Enum ${enumTypeName} {\n${values}\n}\n`;
          enumDefinitions.add(enumDef);
        }
      });
    });

  // Second pass: build table definitions using the enum map
  nodes
    .filter((n) => !n.data.isDeleted && !n.data.isExternal)
    .forEach((node) => {
      // DBML rejects a table with no columns (for example a SQL Server graph edge table)
      if (isMssql && node.data.columns.length === 0) return;
      tableDbml += `Table ${isMssql ? mssqlTableName(node) : dbmlIdentifier(node.data.label)} {\n`;
      if (node.data.comment) {
        tableDbml += `  note: '''${escapeDbmlBlock(commentText(node.data.comment))}'''\n`;
      }

      // SQL Server: a composite primary key must be one table-level constraint
      const compositePkColumns = isMssql
        ? (node.data.columns as Column[]).filter((c) => c.pk)
        : [];
      const hasCompositePk = compositePkColumns.length > 1;

      node.data.columns.forEach((col: Column) => {
        let finalColumnType = col.type;
        const upperType = col.type.toUpperCase();

        if (enumTypeMap.has(`${node.id}-${col.id}`)) {
          finalColumnType = enumTypeMap.get(`${node.id}-${col.id}`)!;
        } else if (isMssql) {
          finalColumnType = mssqlColumnType(col);
        } else if (
          upperType === "SET" &&
          col.enumValues &&
          diagram.dbType === "mysql"
        ) {
          const values = col.enumValues
            .split(",")
            .map((v) => `'${v.trim()}'`)
            .join(", ");
          finalColumnType = `SET(${values})`;
        } else if (
          ["VARCHAR", "CHAR", "BINARY", "VARBINARY", "BIT"].includes(upperType)
        ) {
          let defaultLength = 255;
          if (upperType === "CHAR" || upperType === "BIT") defaultLength = 1;

          // For PostgreSQL, VARCHAR without length is valid and means unlimited
          // For MySQL, we need to provide a default length
          const length =
            col.length || (diagram.dbType === "mysql" ? defaultLength : null);
          if (
            length &&
            (diagram.dbType === "mysql" ||
              (diagram.dbType === "postgres" && (upperType === "CHAR" || upperType === "VARCHAR")))
          ) {
            finalColumnType = `${col.type}(${length})`;
          }
        } else if (["DECIMAL", "NUMERIC"].includes(upperType)) {
          const precision = col.precision;
          const scale = col.scale;
          if (precision !== undefined && scale !== undefined) {
            // No space: DBML quotes a type that contains one, which breaks the DDL
            finalColumnType = `${col.type}(${precision},${scale})`;
          } else if (precision !== undefined) {
            finalColumnType = `${col.type}(${precision})`;
          } else if (diagram.dbType === "mysql") {
            finalColumnType = `${col.type}(10, 2)`;
          }
        }

        // The PostgreSQL exporter quotes upper-case types it doesn't know ("DECIMAL(10,2)",
        // "TIMESTAMPTZ"), and quoted they no longer name the type. Enum names keep their case.
        if (diagram.dbType === "postgres" && !enumTypeMap.has(`${node.id}-${col.id}`)) {
          finalColumnType = finalColumnType.toLowerCase();
        }
        // DBML reads a word after the type as a setting: quote types in several words
        // ("double precision", "timestamp with time zone") and arrays ("text[]").
        if (/[\s[\]]/.test(finalColumnType) && !finalColumnType.startsWith('"')) {
          finalColumnType = `"${diagram.dbType === "postgres" ? finalColumnType.toLowerCase() : finalColumnType}"`;
        }
        tableDbml += `  ${dbmlIdentifier(col.name)} ${finalColumnType}`;

        const settings = [];
        const isComputed = isMssql && isMssqlComputedColumn(col);
        if (col.pk && !hasCompositePk) settings.push("pk");
        if (col.isUnique) settings.push("unique");
        if (col.isAutoIncrement) settings.push("increment");
        if (!col.nullable && !isComputed) settings.push("not null");
        if (
          !isComputed &&
          col.defaultValue !== undefined &&
          col.defaultValue !== null &&
          col.defaultValue !== ""
        ) {
          if (isMssql) {
            settings.push(mssqlDefaultSetting(col.defaultValue));
          } else {
            settings.push(defaultSetting(col.defaultValue, col, diagram.dbType, !!options.forSql));
          }
        }
        if (col.comment) {
          settings.push(`note: ${columnNote(commentText(col.comment))}`);
        }

        if (settings.length > 0) {
          tableDbml += ` [${settings.join(", ")}]`;
        }
        tableDbml += "\n";
      });

      const tableIndices: Index[] = node.data.indices ?? [];
      if (tableIndices.length > 0 || hasCompositePk) {
        tableDbml += `\n  Indexes {\n`;
        if (hasCompositePk) {
          tableDbml += `    (${compositePkColumns
            .map((c) => dbmlIdentifier(c.name))
            .join(", ")}) [pk]\n`;
        }
        tableIndices.forEach((index: Index) => {
          const columnNames = index.columns
            .map(
              (colId: string) =>
                (node.data.columns as Column[]).find(
                  (c: Column) => c.id === colId
                )?.name
            )
            .filter((name): name is string => !!name)
            .map(dbmlIdentifier);
          if (columnNames.length > 0) {
            tableDbml += `    (${columnNames.join(", ")}) [name: '${
              escapeDbmlString(index.name)
            }'${index.isUnique ? ", unique" : ""}]\n`;
          }
        });
        tableDbml += `  }\n`;
      }

      tableDbml += "}\n\n";
    });

  let relationshipsDbml = "";
  // SQL Server: one Ref per composite foreign key, not one per column pair
  const exportedCompositeRefs = new Set<string>();
  if (shouldExportFks) {
  edges.forEach((edge) => {
    const sourceNode = nodes.find((n) => n.id === edge.source) as
      | AppNode
      | undefined;
    const targetNode = nodes.find((n) => n.id === edge.target) as
      | AppNode
      | undefined;
    // Extract column ID from handle ID (format: "columnId-side-type")
    const getColumnIdFromHandle = (
      handleId: string | null | undefined
    ): string | null => {
      if (!handleId) return null;
      // Handle both old format (just column ID) and new format (columnId-side-type)
      const parts = handleId.split("-");
      return parts.length >= 3 ? parts.slice(0, -2).join("-") : handleId;
    };

    const sourceColumnId = getColumnIdFromHandle(edge.sourceHandle);
    const targetColumnId = getColumnIdFromHandle(edge.targetHandle);

    const sourceColumn = sourceNode?.data.columns.find(
      (c: Column) => c.id === sourceColumnId
    );
    const targetColumn = targetNode?.data.columns.find(
      (c: Column) => c.id === targetColumnId
    );

    if (sourceNode && targetNode && sourceColumn && targetColumn) {
      let relationship = "-";
      switch (edge.data?.relationship) {
        case DbRelationship.ONE_TO_ONE:
          relationship = "-";
          break;
        case DbRelationship.ONE_TO_MANY:
          relationship = "<";
          break;
        case DbRelationship.MANY_TO_ONE:
          relationship = ">";
          break;
        case DbRelationship.MANY_TO_MANY:
          relationship = "<>";
          break;
      }
      // DBML puts a one-to-one foreign key on the right-hand table. SQL importers store the
      // table that holds the key as the edge source, so write target - source, unless the
      // source column is clearly the referenced side (its table's only primary key).
      const isSolePk = (node: AppNode, col: Column) =>
        !!col.pk && node.data.columns.filter((c: Column) => c.pk).length === 1;
      const swap =
        relationship === "-" &&
        !(isSolePk(sourceNode, sourceColumn) && !isSolePk(targetNode, targetColumn));
      const leftNode = swap ? targetNode : sourceNode;
      const rightNode = swap ? sourceNode : targetNode;
      const leftColumn = swap ? targetColumn : sourceColumn;
      const rightColumn = swap ? sourceColumn : targetColumn;
      // DBML rejects a reference from a column to itself
      if (sourceNode.id === targetNode.id && sourceColumn.id === targetColumn.id) return;
      const tableName = (node: AppNode) => (isMssql ? mssqlTableName(node) : dbmlIdentifier(node.data.label));
      const refName = edge.data?.constraintName
        ? ` ${dbmlIdentifier(edge.data.constraintName)}`
        : "";
      const settings = isMssql
        ? mssqlRefSettings(edge.data?.onDelete, edge.data?.onUpdate)
        : refSettings(edge.data?.onDelete, edge.data?.onUpdate);
      const sourceNames = edge.data?.sourceColumns ?? [];
      const targetNames = edge.data?.targetColumns ?? [];
      const isCompositeRef =
        sourceNames.length > 1 &&
        sourceNames.length === targetNames.length &&
        sourceNames.every((n) => sourceNode.data.columns.some((c: Column) => c.name === n)) &&
        targetNames.every((n) => targetNode.data.columns.some((c: Column) => c.name === n));

      // A composite foreign key is stored as one edge per column pair: export it once
      if (isCompositeRef) {
        const key = `${edge.source}|${edge.target}|${sourceNames.join(",")}|${targetNames.join(",")}`;
        if (exportedCompositeRefs.has(key)) return;
        exportedCompositeRefs.add(key);
        const leftNames = swap ? targetNames : sourceNames;
        const rightNames = swap ? sourceNames : targetNames;
        relationshipsDbml += `Ref${refName}: ${tableName(leftNode)}.(${leftNames
          .map(dbmlIdentifier)
          .join(", ")}) ${relationship} ${tableName(rightNode)}.(${rightNames
          .map(dbmlIdentifier)
          .join(", ")})${settings}\n`;
      } else {
        relationshipsDbml += `Ref${refName}: ${tableName(leftNode)}.${dbmlIdentifier(
          leftColumn.name
        )} ${relationship} ${tableName(rightNode)}.${dbmlIdentifier(
          rightColumn.name
        )}${settings}\n`;
      }
    }
  });
  }

  // Combine all parts, with enums first to ensure correct dependency order
  const dbmlString =
    Array.from(enumDefinitions).join("\n") + tableDbml + relationshipsDbml;
  return dbmlString;
};

export const exportToDbml = (diagram: Diagram, options: ExportOptions = {}): string => {
  return diagramToDbml(diagram, options);
};

/** DBML has no check constraints, so SQL Server gets them after the tables. */
const mssqlCheckConstraints = (diagram: Diagram): string => {
  const quote = (name: string) => `[${name.replace(/]/g, "]]")}]`;
  return diagram.data.nodes
    .filter((n) => !n.data.isDeleted && !n.data.isExternal)
    .flatMap((n) => {
      const schema = n.data.schema && n.data.schema.toLowerCase() !== "dbo" ? `${quote(n.data.schema)}.` : "";
      return (n.data.checkConstraints ?? [])
        .filter((check) => check.expression.trim())
        .map((check) => {
          const name = check.name.trim() ? ` CONSTRAINT ${quote(check.name.trim())}` : "";
          return `\n\nALTER TABLE ${schema}${quote(n.data.label.trim())} ADD${name} CHECK (${check.expression.trim()})\nGO`;
        });
    })
    .join("");
};

export const exportToSql = (diagram: Diagram, options: ExportOptions = {}): string => {
  if (diagram.dbType === "sqlite") {
    return exportToSqlite(diagram, options);
  }
  if (diagram.dbType === "mongodb" || diagram.dbType === "firestore" || diagram.dbType === "pocketbase") {
    throw new Error(`${dbTypeDisplay[diagram.dbType]} diagrams have no SQL export.`);
  }
  escapeClosingBrackets = diagram.dbType === "mssql";
  try {
    const dbmlString = diagramToDbml(diagram, { ...options, forSql: true });
    const sql = exporter.export(dbmlString, diagram.dbType);
    return diagram.dbType === "mssql" ? sql.trimEnd() + mssqlCheckConstraints(diagram) + "\n" : sql;
  } finally {
    escapeClosingBrackets = false;
  }
};

export const exportToJson = (diagram: Diagram): string => {
  return JSON.stringify(diagram.data, null, 2);
};
