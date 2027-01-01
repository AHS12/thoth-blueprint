import { Settings } from "./types";

export const CHECKPOINT_MIGRATION_STATUS_KEY = "checkpointMigrationStatus";
export const CHECKPOINT_MIGRATION_VERSION_KEY = "checkpointMigrationVersion";
export const CHECKPOINT_GLOBAL_COUNTER_KEY = "checkpointGlobalCounter";

export const relationshipTypes = [
  { value: "one-to-one", label: "One-to-One" },
  { value: "one-to-many", label: "One-to-Many" },
  { value: "many-to-one", label: "Many-to-One" },
  { value: "many-to-many", label: "Many-to-Many" },
];

export const colors = {
  HIGHLIGHT: "#60a5fa",
  DEFAULT_STROKE: "#a1a1aa",
  DEFAULT_INDICATOR: "#4b5563",
  WHITE: "#FFFFFF",
  DEFAULT_TABLE_COLOR: "#60A5FA",
  DEFAULT_DIAGRAM_COLOR: "#A1A1AA",
};

export enum DbRelationship {
  ONE_TO_ONE = "one-to-one",
  ONE_TO_MANY = "one-to-many",
  MANY_TO_ONE = "many-to-one",
  MANY_TO_MANY = "many-to-many",
}

export const DbRelationShipLabel = {
  ONE: "1",
  MANY: "n",
};

const isMac = navigator.userAgent.includes("Mac");
export const CtrlKey = isMac ? "⌘" : "Ctrl";

export const DEFAULT_SETTINGS: Settings = {
  rememberLastPosition: true,
  snapToGrid: false,
  focusTableDuringSelection: false,
  focusRelDuringSelection: false,
  allowTableOverlapDuringCreation: true,
  enableFreePanning: true,
  showRendererStats: false,
  showMinimap: false,
  canvasBackground: "grid",
  edgeLabels: "off",
  edgeMarkers: "chips",
  routeAroundTables: true,
  spaceParallelLines: true,
  penColor: "ink",
  penWidth: 3,
  exportForeignKeyConstraint: true,
  sidebarScale: 1,
  checkpoints: {
    enabled: true,
    intervalMinutes: 5,
    meaningfulChangeThreshold: 20,
    retentionHours: 40,
    maxCountPerDiagram: 50,
  },
  ai: {
    activeProvider: "gemini",
    geminiModel: "gemini-flash-latest",
    openRouterModel: "",
    openRouterFavoriteModels: [],
    ollamaBaseUrl: "http://localhost:11434",
    ollamaModel: "",
    ollamaFavoriteModels: [],
    lmStudioBaseUrl: "http://localhost:1234",
    lmStudioModel: "",
    lmStudioFavoriteModels: [],
  },
};
