import { DbRelationship } from "./constants";
import { displayFieldType, fieldPath } from "./document/fields";
import { diagramEdges } from "./document/references";
import { type AppNode, type Column, type Diagram } from "./types";

/** Mermaid attribute names and types are single tokens: no dots, spaces or angle brackets. */
const mermaidToken = (text: string) => text.trim().replace(/[\s.<>]+/g, "_").replace(/_+$/, "");

const diagramToMermaid = (diagram: Diagram): string => {
  const { nodes } = diagram.data;
  const edges = diagramEdges(diagram);
  let mermaidString = "erDiagram\n";

  // Tables and columns
  nodes
    .filter((n) => !n.data.isDeleted)
    .forEach((node: AppNode) => {
      const tableName = node.data.label.trim();
      mermaidString += `    ${tableName} {\n`;
      node.data.columns.forEach((col: Column) => {
        // Nested MongoDB fields are flattened to their path: address.city -> address_city.
        const columnName = col.parentId ? mermaidToken(fieldPath(node.data.columns, col.id)) : col.name.trim();
        const type = col.parentId || col.itemType ? mermaidToken(displayFieldType(col)) : col.type.replace(/\s/g, "_");
        const pk = col.pk ? " PK" : "";
        const unique = col.isUnique ? " UK" : "";

        // Dropping comments to fix parsing issue with some Mermaid renderers.
        mermaidString += `        ${type} ${columnName}${pk}${unique}\n`;
      });
      mermaidString += `    }\n\n`;
    });

  // Relationships
  edges.forEach((edge) => {
    const sourceNode = nodes.find((n) => n.id === edge.source);
    const targetNode = nodes.find((n) => n.id === edge.target);

    if (sourceNode && targetNode) {
      const sourceTableName = sourceNode.data.label.trim();
      const targetTableName = targetNode.data.label.trim();
      let relationshipSymbol = "";
      switch (edge.data?.relationship) {
        case DbRelationship.ONE_TO_ONE:
          relationshipSymbol = "||--||";
          break;
        case DbRelationship.ONE_TO_MANY:
          relationshipSymbol = "||--o{";
          break;
        case DbRelationship.MANY_TO_ONE:
          relationshipSymbol = "}o--||";
          break;
        case DbRelationship.MANY_TO_MANY:
          relationshipSymbol = "}o--o{";
          break;
        default:
          relationshipSymbol = "||--o{"; // Default to one-to-many
      }

      // A custom edge label wins; a MongoDB reference is otherwise labelled with the field that holds it.
      const viaField = edge.data?.kind === "reference" ? fieldPath(sourceNode.data.columns, edge.data.sourceColumns?.[0] ?? "") : "";
      const label = (edge.data?.label?.trim() || viaField).replace(/"/g, "'");
      mermaidString += `    ${sourceTableName} ${relationshipSymbol} ${targetTableName} : "${label}"\n`;
    }
  });

  return mermaidString;
};

export const exportToMermaid = (diagram: Diagram): string => {
  return diagramToMermaid(diagram);
};
