import { fieldPath } from "@/lib/document/fields";
import { diagramEdges } from "@/lib/document/references";
import { collectionPath } from "@/lib/document/subcollections";
import { getDialect } from "@/lib/dialects";
import type { Diagram } from "@/lib/types";

export interface DiagramContextPayload {
  dbType: Diagram["dbType"];
  /** "supabase" on a PostgreSQL diagram with the Supabase profile. */
  platform?: Diagram["data"]["platform"];
  /** Table node id when a table is selected, else null. */
  selectedNodeId: string | null;
  /** Relationship edge id when selected, else null. */
  selectedEdgeId: string | null;
  /** Human-readable hint for what the user is focused on in the editor. */
  editorFocus: string | null;
  tables: {
    id: string;
    label: string;
    comment?: string;
    /** Firestore: collection path (users/{userId}/orders) and parent collection label for a subcollection. */
    path?: string;
    subcollectionOf?: string;
    /** Owned by the platform (Supabase's auth.users): reference it, never change it. */
    external?: boolean;
    /** PocketBase: base, auth or view. */
    collectionType?: string;
    /** PostgreSQL: row level security is on, and how many policies the table has. */
    rls?: { enabled: boolean; policies: number };
    columns: {
      id: string;
      name: string;
      type: string;
      pk?: boolean;
      nullable?: boolean;
      comment?: string;
      defaultValue?: string | number | boolean | null;
      isUnique?: boolean;
      isAutoIncrement?: boolean;
      /** MongoDB: dotted path of a nested field and the path of its parent. */
      path?: string;
      parent?: string;
      /** MongoDB: element type of an Array field. */
      itemType?: string;
      /** MongoDB: "collection.field" this field references. */
      references?: string;
    }[];
    indices: {
      id: string;
      name: string;
      columns: string[];
      columnIds: string[];
      isUnique?: boolean;
      type?: string;
    }[];
  }[];
  relationships: {
    id: string;
    sourceTableId: string;
    targetTableId: string;
    sourceHandle: string;
    targetHandle: string;
    relationship: string;
  }[];
  /** Set when the user pins one or more tables from "Chat with AI". Null if not pinned. */
  aiChatTarget: {
    primaryTableIds: string[];
    primaryLabels: string[];
    /** Direct neighbors on the diagram of any primary, excluding primary ids. */
    associatedTableIds: string[];
    associatedTableLabels: string[];
  } | null;
  /**
   * Set when the diagram was too big for the model: tables beyond those sent in full,
   * one line each (`label(column TYPE PK, ...)`), most relevant first.
   */
  tableSummaries?: string[];
  /** Set when the diagram was too big: the names of the remaining tables. */
  otherTables?: string[];
  contextStats: {
    totalTables: number;
    /** Tables sent in full detail. */
    includedTables: number;
    /** Tables sent as one-line summaries. */
    summaryTables: number;
    /** Tables sent by name only. */
    nameOnlyTables: number;
    estimatedTokens: number;
    sourceEstimatedTokens: number;
    maxCharacters: number | null;
    truncated: boolean;
  };
}

type DiagramContextOptions = {
  /**
   * Size budget for the JSON. A diagram that fits is sent whole; a bigger one is reduced to
   * the tables relevant to the request. Omit it to send the complete diagram.
   */
  maxCharacters?: number | null;
  focusText?: string;
};

function searchKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/gu, " ").trim();
}

export function buildDiagramContext(
  data: Diagram["data"],
  dbType: Diagram["dbType"],
  selectedNodeId: string | null,
  selectedEdgeId: string | null,
  /** Pinned tables from "Chat with AI" — adds scope + neighbor union to the payload. */
  aiChatPinnedTableIds?: string[] | null,
  options: DiagramContextOptions = {},
): DiagramContextPayload {
  const tableNodes = (data.nodes ?? []).filter((n) => n.type === "table" && !n.data.isDeleted);
  const labelById = new Map(tableNodes.map((n) => [n.id, n]));
  /** MongoDB extras for a field: nesting, Array element type and reference. */
  const mongoExtras = (columns: Diagram["data"]["nodes"][number]["data"]["columns"], c: (typeof columns)[number]) => {
    const extras: { path?: string; parent?: string; itemType?: string; references?: string } = {};
    if (c.parentId) {
      extras.path = fieldPath(columns, c.id);
      extras.parent = fieldPath(columns, c.parentId);
    }
    if (c.itemType) extras.itemType = c.itemType;
    if (c.ref) {
      const target = labelById.get(c.ref.tableId);
      extras.references = target ? `${target.data.label}.${fieldPath(target.data.columns, c.ref.columnId)}` : "(missing collection)";
    }
    return extras;
  };
  const subcollections = !!getDialect(dbType).document?.subcollections;
  /** Firestore: where a collection lives, when it isn't a root collection. */
  const locationOf = (n: (typeof tableNodes)[number]) => {
    if (!subcollections) return {};
    const parent = n.data.parentCollectionId ? labelById.get(n.data.parentCollectionId) : undefined;
    return parent ? { path: collectionPath(n, labelById), subcollectionOf: parent.data.label } : {};
  };
  const tables = tableNodes
    .map((n) => ({
      id: n.id,
      label: n.data.label,
      ...(n.data.comment ? { comment: n.data.comment } : {}),
      ...locationOf(n),
      ...(n.data.isExternal ? { external: true } : {}),
      ...(n.data.pocketbase ? { collectionType: n.data.pocketbase.type } : {}),
      ...(n.data.rlsEnabled || n.data.policies?.length ? { rls: { enabled: !!n.data.rlsEnabled, policies: n.data.policies?.length ?? 0 } } : {}),
      columns: (n.data.columns ?? []).map((c) => ({
        ...mongoExtras(n.data.columns, c),
        id: c.id,
        name: c.name,
        type: c.type,
        ...(c.pk !== undefined ? { pk: c.pk } : {}),
        ...(c.nullable !== undefined ? { nullable: c.nullable } : {}),
        ...(c.comment ? { comment: c.comment } : {}),
        ...(c.defaultValue !== undefined ? { defaultValue: c.defaultValue } : {}),
        ...(c.isUnique !== undefined ? { isUnique: c.isUnique } : {}),
        ...(c.isAutoIncrement !== undefined
          ? { isAutoIncrement: c.isAutoIncrement }
          : {}),
      })),
      indices: (n.data.indices ?? []).map((index) => ({
        id: index.id,
        name: index.name,
        columns: index.columns.map((columnId) =>
          n.data.columns?.some((column) => column.id === columnId) ? fieldPath(n.data.columns, columnId) : columnId,
        ),
        columnIds: index.columns,
        ...(index.isUnique !== undefined ? { isUnique: index.isUnique } : {}),
        ...(index.type !== undefined ? { type: index.type } : {}),
      })),
    }));

  // MongoDB references are derived from fields; SQL relationships are stored edges.
  const edges = diagramEdges({ dbType, data });
  const relationships = edges.map((e) => ({
    id: e.id,
    sourceTableId: e.source,
    targetTableId: e.target,
    sourceHandle: e.sourceHandle ?? "",
    targetHandle: e.targetHandle ?? "",
    relationship: e.data?.relationship ?? "one-to-many",
  }));

  const tableById = new Map(tables.map((t) => [t.id, t]));
  const focusParts: string[] = [];

  let aiChatTarget: DiagramContextPayload["aiChatTarget"] = null;
  const rawPins = aiChatPinnedTableIds?.length ? aiChatPinnedTableIds : [];
  const primaryTableIds: string[] = [];
  const pinSeen = new Set<string>();
  for (const id of rawPins) {
    if (!tableById.has(id) || pinSeen.has(id)) continue;
    pinSeen.add(id);
    primaryTableIds.push(id);
  }

  if (primaryTableIds.length > 0) {
    const primarySet = new Set(primaryTableIds);
    const primaryLabels = primaryTableIds.map(
      (id) => tableById.get(id)!.label,
    );
    const assocIds = new Set<string>();
    for (const pid of primaryTableIds) {
      for (const e of edges) {
        if (e.source === pid) assocIds.add(e.target);
        if (e.target === pid) assocIds.add(e.source);
      }
    }
    const associatedTableIds = [...assocIds]
      .filter((id) => !primarySet.has(id))
      .sort();
    const associatedTableLabels = associatedTableIds.map(
      (id) => tableById.get(id)?.label ?? id,
    );
    aiChatTarget = {
      primaryTableIds,
      primaryLabels,
      associatedTableIds,
      associatedTableLabels,
    };
    const primaryPhrase = primaryLabels.map((l) => `"${l}"`).join(", ");
    const assocPhrase =
      associatedTableLabels.length > 0
        ? associatedTableLabels.map((l) => `"${l}"`).join(", ")
        : "none yet (no other tables linked on the diagram)";
    focusParts.push(
      `AI chat scope: primary tables ${primaryPhrase} (tableIds ${primaryTableIds.join(", ")}). Associated tables are direct neighbors not in the primary set—when the request affects FKs, types, names, or cardinality, keep this subgraph consistent: ${assocPhrase}.`,
    );
  }

  if (selectedNodeId) {
    const t = tableById.get(selectedNodeId);
    if (t) {
      focusParts.push(
        `Selected table: "${t.label}" (use tableId "${selectedNodeId}" in operations).`,
      );
    } else {
      focusParts.push(
        `selectedNodeId is "${selectedNodeId}" (not a visible table id — user may have a note/zone selected or soft-deleted table).`,
      );
    }
  }
  if (selectedEdgeId) {
    const r = relationships.find((x) => x.id === selectedEdgeId);
    if (r) {
      const from = tableById.get(r.sourceTableId)?.label ?? r.sourceTableId;
      const to = tableById.get(r.targetTableId)?.label ?? r.targetTableId;
      focusParts.push(
        `Selected relationship: "${from}" → "${to}" (${r.relationship}), edgeId "${r.id}".`,
      );
    } else {
      focusParts.push(
        `selectedEdgeId "${selectedEdgeId}" not found on current diagram.`,
      );
    }
  }
  const editorFocus = focusParts.length > 0 ? focusParts.join(" ") : null;

  const basePayload = {
    dbType,
    ...(data.platform ? { platform: data.platform } : {}),
    selectedNodeId,
    selectedEdgeId,
    editorFocus,
    tables,
    relationships,
    aiChatTarget,
  };

  const maxCharacters = options.maxCharacters ?? null;
  // Measure table by table and stop once over the budget, so a huge diagram is never
  // serialized whole just to learn that it doesn't fit.
  const tableSizes = new Map<string, number>();
  const sizeOf = (table: DiagramContextPayload["tables"][number]) => {
    let size = tableSizes.get(table.id);
    if (size === undefined) {
      size = JSON.stringify(table).length + 1;
      tableSizes.set(table.id, size);
    }
    return size;
  };
  const relationshipSizes = relationships.map((r) => JSON.stringify(r).length + 1);
  const shellSize = JSON.stringify({ ...basePayload, tables: [], relationships: [] }).length + CONTEXT_STATS_SIZE;
  const relationshipsSize = relationshipSizes.reduce((sum, size) => sum + size, 0);
  let measured = shellSize + relationshipsSize;
  let measuredTables = 0;
  for (const table of tables) {
    if (maxCharacters !== null && measured > maxCharacters) break;
    measured += sizeOf(table);
    measuredTables++;
  }
  // Tables left unmeasured are estimated from the average of those measured (or of a sample,
  // when the relationships alone were over the budget).
  let averageTableSize = measuredTables > 0 ? (measured - shellSize - relationshipsSize) / measuredTables : 0;
  if (measuredTables === 0 && tables.length > 0) {
    const sample = tables.filter((_, index) => index % Math.ceil(tables.length / SIZE_SAMPLE) === 0);
    averageTableSize = sample.reduce((sum, table) => sum + sizeOf(table), 0) / sample.length;
  }
  const fullJsonLength = Math.round(measured + averageTableSize * (tables.length - measuredTables));

  if (maxCharacters === null || fullJsonLength <= maxCharacters) {
    return {
      ...basePayload,
      contextStats: {
        totalTables: tables.length,
        includedTables: tables.length,
        summaryTables: 0,
        nameOnlyTables: 0,
        estimatedTokens: Math.ceil(fullJsonLength / 4),
        sourceEstimatedTokens: Math.ceil(fullJsonLength / 4),
        maxCharacters,
        truncated: false,
      },
    };
  }

  // ---- Too big for the model: send the tables relevant to this request.
  // 1. Start points: pinned tables, the selection, and tables the message names.
  const seeds: string[] = [];
  const seedSet = new Set<string>();
  const addSeed = (id: string | null | undefined) => {
    if (!id || seedSet.has(id) || !tableById.has(id)) return;
    seedSet.add(id);
    seeds.push(id);
  };
  for (const id of aiChatTarget?.primaryTableIds ?? []) addSeed(id);
  addSeed(selectedNodeId);
  if (selectedEdgeId) {
    const edge = relationships.find((r) => r.id === selectedEdgeId);
    addSeed(edge?.sourceTableId);
    addSeed(edge?.targetTableId);
  }
  const matches = tablesMatchingText(tables, options.focusText ?? "");
  for (const id of matches.strong) addSeed(id);

  // 2. Their neighbourhood, nearest first (breadth-first over the relationships).
  const neighbours = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    const list = neighbours.get(a);
    if (list) list.push(b);
    else neighbours.set(a, [b]);
  };
  for (const r of relationships) {
    if (r.sourceTableId === r.targetTableId) continue;
    link(r.sourceTableId, r.targetTableId);
    link(r.targetTableId, r.sourceTableId);
  }
  const order: string[] = [...seeds];
  const distance = new Map<string, number>(seeds.map((id) => [id, 0]));
  for (let head = 0; head < order.length; head++) {
    const id = order[head] as string;
    const d = distance.get(id) ?? 0;
    if (d >= MAX_HOPS) continue;
    for (const next of neighbours.get(id) ?? []) {
      if (distance.has(next)) continue;
      distance.set(next, d + 1);
      order.push(next);
    }
  }
  // 3. Then tables the message only partly matches (best match first), then the most
  //    connected tables: an unscoped question still sees the schema's core.
  for (const id of matches.weak) {
    if (distance.has(id)) continue;
    distance.set(id, MAX_HOPS + 1); // summary only: a partial match may not be the one meant
    order.push(id);
  }
  const rest = tables
    .filter((t) => !distance.has(t.id))
    .sort((a, b) => (neighbours.get(b.id)?.length ?? 0) - (neighbours.get(a.id)?.length ?? 0))
    .map((t) => t.id);
  order.push(...rest);

  // 4. Fill the budget: full detail (what an edit needs), then one-line summaries,
  //    and the names of everything else when they fit, so nothing is invisible.
  const allNamesSize = tables.reduce((sum, t) => sum + t.label.length + 3, 0);
  const sendNames = allNamesSize <= maxCharacters * NAMES_SHARE;
  let remaining = maxCharacters - shellSize - (sendNames ? allNamesSize : 0);
  const fullIds = new Set<string>();
  const summaryIds = new Set<string>();
  const edgesOf = new Map<string, number[]>();
  relationships.forEach((r, index) => {
    for (const id of new Set([r.sourceTableId, r.targetTableId])) {
      const list = edgesOf.get(id);
      if (list) list.push(index);
      else edgesOf.set(id, [index]);
    }
  });
  const included = (id: string) => fullIds.has(id) || summaryIds.has(id);
  // A relationship is sent once both of its tables are; its cost lands on the second one.
  const relationshipCost = (id: string) =>
    (edgesOf.get(id) ?? []).reduce((sum, index) => {
      const r = relationships[index] as (typeof relationships)[number];
      const other = r.sourceTableId === id ? r.targetTableId : r.sourceTableId;
      return other === id || included(other) ? sum + (relationshipSizes[index] ?? 0) : sum;
    }, 0);
  const summaries = new Map<string, string>();
  for (const id of order) {
    const table = tableById.get(id);
    if (!table) continue;
    const links = relationshipCost(id);
    const near = (distance.get(id) ?? Infinity) <= MAX_HOPS;
    if (near && fullIds.size < MAX_FULL_TABLES && sizeOf(table) + links <= remaining) {
      fullIds.add(id);
      remaining -= sizeOf(table) + links;
      continue;
    }
    const summary = summarizeTable(table);
    const cost = summary.length + 3 + links;
    if (cost <= remaining) {
      summaryIds.add(id);
      summaries.set(id, summary);
      remaining -= cost;
    } else if (remaining < MIN_USEFUL_SPACE) {
      break;
    }
  }

  const fullTables = order.filter((id) => fullIds.has(id)).map((id) => tableById.get(id) as (typeof tables)[number]);
  const tableSummaries = order.filter((id) => summaryIds.has(id)).map((id) => summaries.get(id) as string);
  const otherTables = sendNames ? tables.filter((t) => !included(t.id)).map((t) => t.label) : [];
  const sentRelationships = relationships.filter((r) => included(r.sourceTableId) && included(r.targetTableId));
  const trimmedPayload = {
    ...basePayload,
    tables: fullTables,
    relationships: sentRelationships,
    ...(tableSummaries.length ? { tableSummaries } : {}),
    ...(otherTables.length ? { otherTables } : {}),
  };
  const trimmedJsonLength = JSON.stringify(trimmedPayload).length + CONTEXT_STATS_SIZE;
  return {
    ...trimmedPayload,
    contextStats: {
      totalTables: tables.length,
      includedTables: fullTables.length,
      summaryTables: tableSummaries.length,
      nameOnlyTables: otherTables.length,
      estimatedTokens: Math.ceil(trimmedJsonLength / 4),
      sourceEstimatedTokens: Math.ceil(fullJsonLength / 4),
      maxCharacters,
      truncated: true,
    },
  };
}

/** Tables sent in full detail when a diagram has to be reduced; the rest go as summaries. */
const MAX_FULL_TABLES = 60;
/** How far from the pinned / selected / named tables the neighbourhood reaches. */
const MAX_HOPS = 3;
/** The names of all tables are sent while they take at most this share of the budget. */
const NAMES_SHARE = 0.25;
/** Below this much room left, stop looking for smaller tables that would still fit. */
const MIN_USEFUL_SPACE = 200;
/** Partly matching tables considered, best first. */
const MAX_WEAK_MATCHES = 200;
/** Tables measured to estimate the size of a diagram too big to measure whole. */
const SIZE_SAMPLE = 50;
/** Room kept for the contextStats object added after sizing. */
const CONTEXT_STATS_SIZE = 260;

/**
 * Tables the user's message refers to. Strong: the message contains the table's name, or every
 * part of it (`shipment_event_3` for "shipment event 3"). Weak: some words match the table's
 * name parts, its columns or its indexes; best first, at most MAX_WEAK_MATCHES.
 */
function tablesMatchingText(tables: DiagramContextPayload["tables"], text: string): { strong: string[]; weak: string[] } {
  const focusKey = searchKey(text);
  if (!focusKey) return { strong: [], weak: [] };
  const focusTokens = new Set(focusKey.split(" ").filter((token) => token.length >= 3));
  const strong: string[] = [];
  const weak: { id: string; score: number }[] = [];
  for (const table of tables) {
    const tableKey = searchKey(table.label);
    if (!tableKey) continue;
    const parts = tableKey.split(" ").filter(Boolean);
    if (` ${focusKey} `.includes(` ${tableKey} `) || (parts.length > 1 && parts.every((part) => focusKey.split(" ").includes(part)))) {
      strong.push(table.id);
      continue;
    }
    let score = parts.filter((part) => part.length >= 3 && focusTokens.has(part)).length * 2;
    for (const column of table.columns) {
      const key = searchKey(column.name);
      if (key.length >= 3 && ` ${focusKey} `.includes(` ${key} `)) score += 1;
    }
    for (const index of table.indices) {
      const key = searchKey(index.name);
      if (key.length >= 3 && ` ${focusKey} `.includes(` ${key} `)) score += 1;
    }
    if (score > 0) weak.push({ id: table.id, score });
  }
  weak.sort((a, b) => b.score - a.score);
  return { strong, weak: weak.slice(0, MAX_WEAK_MATCHES).map((match) => match.id) };
}

/** One line per table: `label(column TYPE PK, other TYPE NULL, ref TYPE -> users._id)`. */
function summarizeTable(table: DiagramContextPayload["tables"][number]): string {
  const columns = table.columns.map((column) => {
    const name = column.path ?? column.name;
    const flags = [
      column.pk ? "PK" : "",
      column.nullable ? "NULL" : "",
      column.references ? `-> ${column.references}` : "",
    ].filter(Boolean);
    return [name, column.type, ...flags].join(" ");
  });
  return `${table.label}(${columns.join(", ")})`;
}

/** Gemini's current models take about a million tokens of input. */
export const GEMINI_CONTEXT_TOKENS = 1_000_000;

/**
 * How many characters of diagram JSON to send. Half the model's context (the rest is for the
 * instructions, the chat history and the answer), at most 150,000 tokens, counting about three
 * characters per token since ids and JSON punctuation tokenize poorly. Unknown context sizes are
 * assumed to be 128K for cloud models and 32K for local ones.
 */
export function contextBudgetCharacters({
  contextLength,
  local,
  reservedCharacters,
}: {
  contextLength: number | null | undefined;
  local: boolean;
  /** Instructions, history and the message itself. */
  reservedCharacters: number;
}): number {
  const contextTokens = contextLength && contextLength > 0 ? contextLength : local ? 32_000 : 128_000;
  const tokens = Math.min(contextTokens * 0.5, 150_000);
  return Math.max(16_000, Math.floor(tokens * 3) - reservedCharacters);
}

export function diagramContextToPromptJson(ctx: DiagramContextPayload): string {
  return JSON.stringify(ctx);
}
