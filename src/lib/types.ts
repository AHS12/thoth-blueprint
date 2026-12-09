/** Side of a node an edge handle sits on. */
type HandleSide = "left" | "right" | "top" | "bottom";

/**
 * Shape of a diagram node as it is stored and drawn. It keeps the fields of the
 * React Flow node type the app used before moving to Thoth Flow, so diagrams
 * saved by earlier versions load unchanged.
 */
export interface Node<NodeData extends Record<string, unknown> = Record<string, unknown>, NodeType extends string = string> {
  id: string;
  type: NodeType;
  position: { x: number; y: number };
  data: NodeData;
  width?: number;
  height?: number;
  zIndex?: number;
  selected?: boolean;
  dragging?: boolean;
  draggable?: boolean;
  selectable?: boolean;
  connectable?: boolean;
  deletable?: boolean;
  hidden?: boolean;
  parentId?: string;
  sourcePosition?: HandleSide;
  targetPosition?: HandleSide;
  style?: Record<string, unknown>;
  className?: string;
  dragHandle?: string;
  extent?: [[number, number], [number, number]];
  expandParent?: boolean;
  measured?: { width?: number; height?: number };
}

/** Shape of a stored relationship edge (see `Node` for why the extra fields exist). */
export interface Edge<EdgeDataType extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  type?: string;
  data?: EdgeDataType;
  selected?: boolean;
  selectable?: boolean;
  deletable?: boolean;
  /** Whether the ends can be dragged to other columns (Thoth Flow's edge `reconnectable`). */
  reconnectable?: boolean;
  /** Width of the invisible strip around the line that hovers and clicks hit, in CSS px. */
  interactionWidth?: number;
  hidden?: boolean;
  animated?: boolean;
  zIndex?: number;
  style?: Record<string, unknown>;
  className?: string;
}

export type DatabaseType = "mysql" | "postgres" | "sqlite" | "mssql" | "mongodb" | "firestore";
export type AiProviderId = "gemini" | "openrouter" | "ollama" | "lmstudio";
export type CombinedNode = AppNode | AppNoteNode | AppZoneNode;
export type ElementType = "table" | "note" | "zone" | "relationship";
export type ProcessedNode = (AppNode | AppNoteNode | AppZoneNode) & {
  draggable: boolean;
};
export type ColumnGeneratedType = "VIRTUAL" | "STORED";
export type IndexType = "INDEX" | "UNIQUE" | "FULLTEXT" | "SPATIAL";
export type ProcessedEdge = Omit<AppEdge, "type"> & {
  type: string;
  selectable: boolean;
  data: {
    relationship: string;
    isHighlighted: boolean;
    isPositionLocked?: boolean;
    centerX?: number;
    centerY?: number;
    /**
     * Set while edge labels are on: the midpoint label shows the cardinality ("1 : n")
     * plus this detail (constraint name, columns, field path or custom text), and the
     * end badges are left out.
     */
    edgeLabel?: { detail?: string };
    /** End markers drawn when labels are off: rounded chips (default) or crow's foot. */
    endMarkers?: EdgeMarkerStyle;
  };
};

export interface Diagram {
  id?: number;
  name: string;
  dbType: DatabaseType;
  data: {
    nodes: AppNode[]; //tables
    edges: AppEdge[]; //relations
    notes?: AppNoteNode[];
    zones?: AppZoneNode[];
    viewport: { x: number; y: number; zoom: number };
    isLocked?: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date | null;
}

export interface AppState {
  key: string;
  value: string | number;
}

export type AiChatMessage = { role: "user" | "model"; content: string };

export interface AiChatSession {
  diagramId: number;
  messages: AiChatMessage[];
  updatedAt: number;
}

export type CheckpointType = "automatic" | "manual" | "migration";

export interface DiagramCheckpoint {
  id?: number;
  diagramId: number;
  checkpointNumber: number;
  type: CheckpointType;
  data: Diagram["data"];
  createdAt: Date;
  label?: string;
  triggerReason?: string;
  appVersion?: string;
}

export interface CheckpointSettings {
  enabled: boolean;
  intervalMinutes: number;
  meaningfulChangeThreshold: number;
  retentionHours: number;
  maxCountPerDiagram: number;
}
/** MongoDB: the field another field's value points at (usually a collection's `_id`). */
export interface FieldReference {
  /** Target collection node id: stable across renames. */
  tableId: string;
  /** Target field id. */
  columnId: string;
  /** Bend the user dragged into the reference's edge, like EdgeData's centerX / centerY. */
  centerX?: number;
  centerY?: number;
  /** Custom text for the reference's edge label; replaces the field path. */
  label?: string;
}

export interface Column {
  id: string;
  name: string;
  type: string;
  pk?: boolean;
  nullable?: boolean;
  defaultValue?: string | number | boolean | null | undefined;
  isUnique?: boolean;
  isAutoIncrement?: boolean;
  comment?: string;
  enumValues?: string;
  length?: number;
  precision?: number;
  scale?: number;
  isUnsigned?: boolean;
  charset?: string;
  collation?: string;
  isGenerated?: boolean;
  generatedExpression?: string;
  generatedType?: ColumnGeneratedType;
  /** MongoDB: id of the Object / Array-of-Object field this sub-field belongs to. */
  parentId?: string;
  /** MongoDB: element type when `type` is "Array" (e.g. "ObjectId", "Object", "String"). */
  itemType?: string;
  /** MongoDB: sub-fields of this Object / Array-of-Object field are folded away. */
  isCollapsed?: boolean;
  /** MongoDB: this field holds ids of documents in another collection. */
  ref?: FieldReference;
  /** MongoDB: the user dismissed the "looks like a reference" suggestion for this field. */
  refSuggestionDismissed?: boolean;
}

export interface Index {
  id: string;
  name: string;
  columns: string[];
  isUnique?: boolean;
  type?: IndexType;
  /** Firestore: COLLECTION (default) or COLLECTION_GROUP. */
  queryScope?: "COLLECTION" | "COLLECTION_GROUP";
  /** Firestore: per-field order or array-contains, by column id. Unset means ASCENDING. */
  fieldModes?: Record<string, FirestoreIndexFieldMode>;
}

export type FirestoreIndexFieldMode = "ASCENDING" | "DESCENDING" | "CONTAINS";

export interface CheckConstraint {
  name: string;
  expression: string;
}

export interface PartitionInfo {
  type: string;
  expression: string;
  partitions?: number;
}

export interface TableNodeData extends Record<string, unknown> {
  label: string;
  schema?: string;
  qualifiedName?: string;
  columns: Column[];
  indices?: Index[];
  comment?: string;
  color?: string;
  isDeleted?: boolean;
  deletedAt?: Date;
  order?: number;
  isPositionLocked?: boolean;
  onDelete?: (ids: string[]) => void;
  checkConstraints?: CheckConstraint[];
  partitionInfo?: PartitionInfo;
  /** Firestore: the collection this one lives under (a subcollection), by node id. */
  parentCollectionId?: string;
  /** Firestore: name of the parent document's path parameter, e.g. "userId" in users/{userId}/orders. */
  parentDocParam?: string;
  /** Firestore: the collection is also queried as a collection group (across every parent). */
  isCollectionGroup?: boolean;
  /**
   * Canvas-only, never persisted: what each referencing field points at, and
   * whether the card shows connection handles. Set while drawing MongoDB diagrams.
   */
  renderHints?: TableRenderHints;
}

export interface TableRenderHints {
  /** Field id -> target collection label, or null when the target is gone. */
  references?: Record<string, string | null>;
  /** Title drawn instead of the label, e.g. a Firestore subcollection's path. */
  title?: string;
  hideHandles?: boolean;
}

export interface NoteNodeData extends Record<string, unknown> {
  text: string;
  color?: string;
  onUpdate?: (id: string, data: Partial<NoteNodeData>) => void;
  onDelete?: (ids: string[]) => void;
  isPositionLocked?: boolean;
}

export interface ZoneNodeData extends Record<string, unknown> {
  name: string;
  color?: string;
  onUpdate?: (id: string, data: Partial<ZoneNodeData>) => void;
  onDelete?: (ids: string[]) => void;
  onCreateTableAtPosition?: (position: { x: number; y: number }) => void;
  onCreateNoteAtPosition?: (position: { x: number; y: number }) => void;
  isLocked?: boolean;
}

export interface EdgeData extends Record<string, unknown> {
  relationship: string;
  isHighlighted?: boolean;
  isPositionLocked?: boolean;
  constraintName?: string;
  sourceColumns?: string[];
  targetColumns?: string[];
  onDelete?: string;
  onUpdate?: string;
  deferrable?: boolean;
  initiallyDeferred?: boolean;
  isComposite?: boolean;
  /** Custom edge label text; replaces the automatic label when labels are shown. */
  label?: string;
  /**
   * "reference": derived from a document field's `ref`, not stored or edited as a relationship.
   * "subcollection": derived from a Firestore collection's `parentCollectionId`.
   */
  kind?: "reference" | "subcollection";
  centerX?: number;
  centerY?: number;
}

export interface Settings {
  rememberLastPosition: boolean;
  snapToGrid: boolean;
  focusTableDuringSelection: boolean;
  focusRelDuringSelection: boolean;
  allowTableOverlapDuringCreation: boolean;
  enableFreePanning: boolean;
  /** Show the canvas's node / draw-count / frame-time readout. */
  showRendererStats: boolean;
  /** Show the minimap in the corner of the canvas. */
  showMinimap: boolean;
  /** The pattern behind the diagram. */
  canvasBackground: CanvasBackground;
  /** What relationship edges show at their midpoint. */
  edgeLabels: EdgeLabelMode;
  /** How relationship ends show their cardinality: "1"/"N" chips or crow's foot notation. */
  edgeMarkers: EdgeMarkerStyle;
  exportForeignKeyConstraint: boolean;
  sidebarScale: number;
  checkpoints: CheckpointSettings;
  ai: AiSettings;
}

/** Relationship edge labels: off (end badges), cardinality only, plus the constraint name, or plus the columns. */
export type EdgeMarkerStyle = "chips" | "crowsfoot";

/** Canvas pattern: dots, lines, a fine grid with a coarse one over it, crosses, or nothing. */
export type CanvasBackground = "dots" | "lines" | "grid" | "cross" | "none";

export type EdgeLabelMode = "off" | "cardinality" | "name" | "columns";

export interface AiSettings {
  activeProvider: AiProviderId;
  geminiModel: string;
  openRouterModel: string;
  openRouterFavoriteModels: string[];
  ollamaBaseUrl: string;
  ollamaModel: string;
  ollamaFavoriteModels: string[];
  lmStudioBaseUrl: string;
  lmStudioModel: string;
  lmStudioFavoriteModels: string[];
}

export type AppNode = Node<TableNodeData, "table">;
export type AppNoteNode = Node<NoteNodeData, "note">;
export type AppZoneNode = Node<ZoneNodeData, "zone">;
export type AppEdge = Edge<EdgeData>;
