import { tableColors } from "@/lib/colors";
import { type AppEdge, type AppNode, type Column, type Diagram } from "@/lib/types";
import { useStore } from "@/store/store";

const TYPES = ["BIGINT", "INT", "VARCHAR(255)", "TEXT", "BOOLEAN", "TIMESTAMP", "DECIMAL(10,2)", "JSONB", "UUID", "DATE"];
const WORDS = ["user", "order", "invoice", "product", "account", "session", "payment", "shipment", "audit", "tenant", "role", "ticket", "event", "report", "channel"];

/**
 * Builds a synthetic diagram of `tableCount` tables laid out on a grid, each
 * linked to a few earlier tables. Used to load-test the canvas renderers.
 */
export function buildStressDiagram(tableCount: number, seed = 1): Diagram["data"] {
  let state = seed >>> 0 || 1;
  const random = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;

  const perRow = Math.ceil(Math.sqrt(tableCount * 1.6));
  const nodes: AppNode[] = [];
  const edges: AppEdge[] = [];
  let rowY = 0;
  let rowHeight = 0;

  for (let i = 0; i < tableCount; i++) {
    const columnCount = 4 + Math.floor(random() * 14);
    const columns: Column[] = [{ id: `t${i}_c0`, name: "id", type: "BIGINT", pk: true, nullable: false }];
    for (let c = 1; c < columnCount; c++) {
      columns.push({
        id: `t${i}_c${c}`,
        name: c < 3 && i > 0 ? `${pick(WORDS)}_id` : `${pick(WORDS)}_${pick(WORDS)}`,
        type: pick(TYPES),
        nullable: random() < 0.4,
      });
    }
    if (i % perRow === 0 && i > 0) {
      rowY += rowHeight + 90;
      rowHeight = 0;
    }
    rowHeight = Math.max(rowHeight, 80 + columnCount * 29);
    nodes.push({
      id: `t${i}`,
      type: "table",
      position: { x: (i % perRow) * 420, y: rowY },
      data: {
        label: `${pick(WORDS)}_${pick(WORDS)}_${i}`,
        color: pick(tableColors),
        columns,
        order: i,
      },
    });

    const links = i === 0 ? 0 : random() < 0.75 ? 1 : 2;
    for (let l = 0; l < links; l++) {
      // Mostly nearby tables, so edges resemble a real schema rather than a hairball.
      const target = Math.max(0, i - 1 - Math.floor(random() * Math.min(i, perRow + 3)));
      const targetRight = (target % perRow) < (i % perRow);
      edges.push({
        id: `e${i}_${l}`,
        source: `t${i}`,
        target: `t${target}`,
        sourceHandle: `t${i}_c${1 + l}-${targetRight ? "left" : "right"}-source`,
        targetHandle: `t${target}_c0-${targetRight ? "right" : "left"}-target`,
        type: "custom",
        data: { relationship: "many-to-one" },
      });
    }
  }

  return { nodes, edges, notes: [], zones: [], viewport: { x: 0, y: 0, zoom: 1 }, isLocked: false };
}

/**
 * Development-only console helper:
 *   await __thothStress(5000)
 * creates and opens a synthetic diagram with that many tables.
 */
export function registerStressHelper(): void {
  (window as unknown as Record<string, unknown>)["__thothStress"] = async (tableCount = 2000, seed = 1) => {
    await useStore.getState().createDiagram({
      name: `Stress test (${tableCount} tables)`,
      dbType: "postgres",
      data: buildStressDiagram(tableCount, seed),
    });
    return `Created a diagram with ${tableCount} tables.`;
  };
}
