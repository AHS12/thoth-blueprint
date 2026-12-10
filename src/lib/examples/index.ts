import { type AppEdge, type AppNode, type AppNoteNode, type AppZoneNode, type DatabaseType, type Diagram } from "@/lib/types";
import { FIT_ON_OPEN_VIEWPORT } from "@/lib/viewport";
import { useStore } from "@/store/store";

/**
 * Ready-made diagrams that show what the editor can do. Each one is kept as source text (SQL, a
 * PocketBase export, Firestore documents) and built with the normal importer when it is opened, so the
 * examples always match what the importers produce and cost nothing until someone picks one.
 * Opened examples are ordinary diagrams: the user can edit, rename or delete them.
 */

export type ExampleKey = "postgres-ecommerce" | "supabase-saas" | "pocketbase-blog" | "firestore-chat";

export interface ExampleInfo {
  key: ExampleKey;
  /** Picker card title and summary, translated at render. The diagram it opens stays English. */
  titleKey: `onboarding:examples.${ExampleTextKey}.title`;
  /** Short platform label for the card ("PostgreSQL"). */
  platform: string;
  /** Matches a database choice key, for its icon. */
  database: DatabaseType | "supabase";
  summaryKey: `onboarding:examples.${ExampleTextKey}.summary`;
}

type ExampleTextKey = "postgresEcommerce" | "supabaseSaas" | "pocketbaseBlog" | "firestoreChat";

export const EXAMPLES: readonly ExampleInfo[] = [
  {
    key: "postgres-ecommerce",
    titleKey: "onboarding:examples.postgresEcommerce.title",
    platform: "PostgreSQL",
    database: "postgres",
    summaryKey: "onboarding:examples.postgresEcommerce.summary",
  },
  {
    key: "supabase-saas",
    titleKey: "onboarding:examples.supabaseSaas.title",
    platform: "Supabase",
    database: "supabase",
    summaryKey: "onboarding:examples.supabaseSaas.summary",
  },
  {
    key: "pocketbase-blog",
    titleKey: "onboarding:examples.pocketbaseBlog.title",
    platform: "PocketBase",
    database: "pocketbase",
    summaryKey: "onboarding:examples.pocketbaseBlog.summary",
  },
  {
    key: "firestore-chat",
    titleKey: "onboarding:examples.firestoreChat.title",
    platform: "Firestore",
    database: "firestore",
    summaryKey: "onboarding:examples.firestoreChat.summary",
  },
];

interface BuiltExample {
  name: string;
  dbType: DatabaseType;
  data: Diagram["data"];
}

const TABLE_WIDTH = 288;
const tableHeight = (node: AppNode) => 60 + 32 * (node.data.columns?.length ?? 0);

function bounds(nodes: readonly AppNode[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.position.x);
    minY = Math.min(minY, node.position.y);
    maxX = Math.max(maxX, node.position.x + TABLE_WIDTH);
    maxY = Math.max(maxY, node.position.y + tableHeight(node));
  }
  return { minX, minY, maxX, maxY };
}

/** A note above the top-left corner of the diagram that says what the example shows. */
function introNote(nodes: readonly AppNode[], text: string): AppNoteNode {
  const { minX, minY } = nodes.length ? bounds(nodes) : { minX: 0, minY: 0 };
  return {
    id: `note-example-${Date.now()}`,
    type: "note",
    position: { x: minX, y: minY - 230 },
    width: 320,
    height: 190,
    data: { text },
  };
}

/** Lays each group of tables out on its own, side by side, and draws a zone around each group. */
async function layoutInZones(
  data: Diagram["data"],
  groups: readonly { name: string; color: string; tables: readonly string[] }[],
): Promise<Diagram["data"]> {
  const { organizeTablesByRelationships } = await import("@/lib/layout-algorithms");
  const byName = new Map(data.nodes.map((node) => [node.data.label.toLowerCase(), node]));
  const placed: AppNode[] = [];
  const zones: AppZoneNode[] = [];
  const PADDING = 48;
  let offsetX = 0;

  groups.forEach((group, index) => {
    const members = group.tables.map((name) => byName.get(name)).filter((node): node is AppNode => !!node);
    if (members.length === 0) return;
    const ids = new Set(members.map((node) => node.id));
    const groupEdges = data.edges.filter((edge: AppEdge) => ids.has(edge.source) && ids.has(edge.target));
    const laidOut = organizeTablesByRelationships(members, groupEdges, { startX: offsetX + PADDING, startY: PADDING + 40 });
    const box = bounds(laidOut);
    zones.push({
      id: `zone-example-${index}-${Date.now()}`,
      type: "zone",
      position: { x: box.minX - PADDING, y: box.minY - PADDING - 40 },
      width: box.maxX - box.minX + PADDING * 2,
      height: box.maxY - box.minY + PADDING * 2 + 40,
      zIndex: -1,
      data: { name: group.name, color: group.color },
    });
    placed.push(...laidOut);
    offsetX = box.maxX + PADDING * 3;
  });

  const grouped = new Set(placed.map((node) => node.id));
  const rest = data.nodes.filter((node) => !grouped.has(node.id));
  return { ...data, nodes: [...placed, ...rest], zones: [...(data.zones ?? []), ...zones] };
}

async function buildExample(key: ExampleKey): Promise<BuiltExample> {
  switch (key) {
    case "postgres-ecommerce": {
      const [{ POSTGRES_ECOMMERCE_SQL, POSTGRES_ECOMMERCE_ZONES }, { parsePostgreSqlDdlAsync }] = await Promise.all([
        import("./postgresEcommerce"),
        import("@/lib/importer/postgres-ddl-parser"),
      ]);
      const parsed = await parsePostgreSqlDdlAsync(POSTGRES_ECOMMERCE_SQL, undefined, false);
      const data = await layoutInZones(parsed, POSTGRES_ECOMMERCE_ZONES);
      const note = introNote(data.nodes, "Example: an online shop in PostgreSQL.\n\nClick a table to edit it in the sidebar, drag between columns to add a relationship, and try File → Generate Code.");
      return { name: "Example: Online shop", dbType: "postgres", data: { ...data, notes: [...(data.notes ?? []), note] } };
    }
    case "supabase-saas": {
      const [{ SUPABASE_SAAS_SQL }, { parseSupabaseSql }] = await Promise.all([
        import("./supabaseSaas"),
        import("@/lib/supabase/supabaseImport"),
      ]);
      const { data } = await parseSupabaseSql(SUPABASE_SAAS_SQL, undefined, true);
      const note = introNote(data.nodes, "Example: a team task tracker on Supabase.\n\nTables point at auth.users, and each has row level security with policies (open a table in the sidebar to see them). Export a migration or the Database type from File.");
      return { name: "Example: Team task tracker", dbType: "postgres", data: { ...data, platform: "supabase", notes: [...(data.notes ?? []), note] } };
    }
    case "pocketbase-blog": {
      const [{ pocketBaseBlogSchema }, { parsePocketBaseCollections, pocketBaseToDiagramData }] = await Promise.all([
        import("./pocketbaseBlog"),
        import("@/lib/pocketbase/collections"),
      ]);
      const { collections } = parsePocketBaseCollections(pocketBaseBlogSchema());
      const { data } = pocketBaseToDiagramData(collections);
      const note = introNote(data.nodes, "Example: a blog in PocketBase.\n\nRelation fields link the collections, and each collection's API rules are in the sidebar. Export pb_schema.json to import it into PocketBase.");
      return { name: "Example: Blog", dbType: "pocketbase", data: { ...data, notes: [...(data.notes ?? []), note] } };
    }
    case "firestore-chat": {
      const [{ FIRESTORE_CHAT_DOCUMENTS }, { firestoreCollectionsFromDocuments, firestoreCollectionsToDiagramData }] = await Promise.all([
        import("./firestoreChat"),
        import("@/lib/document/firestoreImport"),
      ]);
      const { data } = firestoreCollectionsToDiagramData(firestoreCollectionsFromDocuments(FIRESTORE_CHAT_DOCUMENTS, "documents"));
      const note = introNote(data.nodes, "Example: a chat app in Firestore.\n\nChats hold messages and read states as subcollections; reference fields point at users and chats. Generate typed models from File → Generate Code.");
      return { name: "Example: Chat app", dbType: "firestore", data: { ...data, notes: [...(data.notes ?? []), note] } };
    }
  }
}

function uniqueName(base: string, existing: readonly string[]): string {
  const taken = new Set(existing.map((name) => name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** Builds the example, adds it as a new diagram and opens it, fitted to the screen. */
export async function openExample(key: ExampleKey): Promise<void> {
  const example = await buildExample(key);
  const store = useStore.getState();
  await store.runCheckpointMigration();
  const existing = store.diagrams.filter((d) => !d.deletedAt).map((d) => d.name);
  await store.importDiagram({
    name: uniqueName(example.name, existing),
    dbType: example.dbType,
    data: { ...example.data, viewport: FIT_ON_OPEN_VIEWPORT, isLocked: false },
  });
}
