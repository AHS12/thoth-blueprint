import {
  clearAiChatHistory,
  loadAiChatHistory,
  saveAiChatHistory,
} from "@/lib/ai/aiChatHistory";
import {
  buildDiagramContext,
  contextBudgetCharacters,
  GEMINI_CONTEXT_TOKENS,
  diagramContextToPromptJson,
} from "@/lib/ai/buildDiagramContext";
import {
  callGeminiDiagramAssistant,
  GEMINI_DIAGRAM_MODEL,
} from "@/lib/ai/callGemini";
import {
  callOpenRouterDiagramAssistant,
  listOpenRouterModels,
  type OpenRouterModel,
} from "@/lib/ai/openRouter";
import {
  callLocalDiagramAssistant,
  listLocalAiModels,
} from "@/lib/ai/localProviders";
import { DIAGRAM_ASSISTANT_INSTRUCTION } from "@/lib/ai/diagramAssistantInstruction";
import { retryAiRequest } from "@/lib/ai/retryAiRequest";
import type { AiModel, LocalAiProviderId } from "@/lib/ai/aiProviderTypes";
import {
  loadAiKeyFromSession,
  hasEncryptedAiKey,
} from "@/lib/ai/aiCredentialStorage";
import type { AiChatMessage, AiProviderId } from "@/lib/types";
import { useStore } from "@/store/store";
import { showError, showSuccess, showUndoable } from "@/utils/toast";
import { undo } from "@/store/history";
import { cn } from "@/lib/utils";
import { formatNumber } from "@/i18n/format";
import {
  Bot,
  CircleHelp,
  Square,
  Lock,
  SendHorizontal,
  Settings2,
  Sparkles,
  Trash2,
  User,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Trans, useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import {
  AiProvidersDialog,
  type AiApiKeysRef,
  type AiCredentialStatuses,
  type AiLocalConnectionStatuses,
} from "./AiProvidersDialog";
import { AiModelPicker } from "./AiModelPicker";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { ScrollArea } from "./ui/scroll-area";
import { Textarea } from "./ui/textarea";

const MAX_PATCH_REPAIR_ATTEMPTS = 2;
/** Provider retries in `retryAiRequest`, shown in the status line. */
const MAX_PROVIDER_ATTEMPTS = 2;
/** Keys shown as they are in the composer hint. */
const SEND_KEY = "Enter";
const NEWLINE_KEYS = "Shift + Enter";
/**
 * Messages the app itself writes into the chat. They are stored (and sent back to the model) in
 * English, like the rest of the history, and translated only when shown.
 */
const APP_MESSAGE_KEYS = {
  "No diagram changes in this response.": "chat.appMessages.noChanges",
  "Changes applied to the diagram.": "chat.appMessages.applied",
  "Done.": "chat.appMessages.done",
  "Stopped. No changes were made.": "chat.appMessages.stopped",
  "Model did not return a valid patch.": "chat.appMessages.invalidPatch",
  "Model did not return valid JSON.": "chat.appMessages.invalidJson",
  "Diagram is locked.": "chat.appMessages.locked",
  "No diagram selected.": "chat.appMessages.noDiagram",
  "Invalid AI response format.": "chat.appMessages.invalidFormat",
} as const;

function localizeAppMessage(content: string, t: TFunction<"ai">): string {
  const exact = APP_MESSAGE_KEYS[content as keyof typeof APP_MESSAGE_KEYS];
  if (exact) return t(exact);
  return content
    .replace(/\*\*Changes were not applied:\*\* ([^\n]*)/, (_match, reason: string) => {
      const key = APP_MESSAGE_KEYS[reason as keyof typeof APP_MESSAGE_KEYS];
      return `**${t("chat.appMessages.notApplied")}** ${key ? t(key) : reason}`;
    })
    .replace(/^Request failed: /, `${t("chat.appMessages.requestFailed")} `)
    .replace(/\n\nRaw output:\n\n/, `\n\n${t("chat.appMessages.rawOutput")}\n\n`);
}

/** Provider names, shown as they are in every language. */
const PROVIDER_LABELS: Record<AiProviderId, string> = {
  gemini: "Google Gemini",
  openrouter: "OpenRouter",
  ollama: "Ollama",
  lmstudio: "LM Studio",
};

/** The status line under the thinking indicator, translated when it renders. */
type AiStatus =
  | { key: "thinking" | "generating" | "validating" }
  | { key: "generatingChars"; values: { chars: string } }
  | { key: "retrying" | "repairing"; values: { attempt: number; max: number } };
const THINKING: AiStatus = { key: "thinking" };

function parseModelJson(text: string): unknown {
  let t = text.trim();
  if (t.startsWith("```")) {
    t = t
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/u, "")
      .trim();
  }
  return JSON.parse(t) as unknown;
}

function AiChatThinkingIndicator({
  status,
  text,
}: {
  status: string;
  text: string;
}) {
  const { t } = useTranslation("ai");
  return (
    <div
      className="flex flex-row gap-2.5"
      aria-busy="true"
      aria-live="polite"
      aria-label={t("chat.thinkingLabel")}
    >
      <div className="relative flex h-8 w-8 shrink-0 items-center justify-center">
        <span
          className="absolute inset-0 rounded-full bg-primary/15 animate-ping"
          style={{ animationDuration: "2s" }}
        />
        <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-muted text-primary ring-2 ring-primary/20 ring-offset-2 ring-offset-background">
          <Sparkles className="h-4 w-4" aria-hidden />
        </span>
      </div>
      <div
        className={cn(
          "max-w-[min(100%,32rem)] rounded-2xl rounded-ss-md border border-primary/15 px-3.5 py-2.5 shadow-sm",
          text
            ? "bg-muted/70"
            : "bg-gradient-to-r from-muted/70 via-primary/[0.12] to-muted/70 bg-[length:400%_100%] animate-ai-chat-shimmer",
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">{status}</p>
          <span className="flex items-center gap-1 pt-0.5" aria-hidden>
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="h-1.5 w-1.5 rounded-full bg-primary/80 animate-ai-thinking-dot"
                style={{ animationDelay: `${i * 140}ms` }}
              />
            ))}
          </span>
        </div>
        {text && (
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border/60 bg-background/70 p-2 text-xs leading-relaxed text-foreground/80">
            {text}
          </pre>
        )}
      </div>
    </div>
  );
}

export default function AiChatTab({
  isLocked,
  onRequestClose,
  variant = "sidebar",
}: {
  isLocked: boolean;
  onRequestClose?: () => void;
  variant?: "sidebar" | "floating";
}) {
  const { t } = useTranslation(["ai", "common"]);
  const apiKeysRef: AiApiKeysRef = useRef<Record<AiProviderId, string | null>>({
    gemini: null,
    openrouter: null,
    ollama: null,
    lmstudio: null,
  });
  const chatScrollEndRef = useRef<HTMLDivElement>(null);
  /** The running request, so Stop can abort it. */
  const abortRef = useRef<AbortController | null>(null);
  const [providersDialogOpen, setProvidersDialogOpen] = useState(false);
  const [clearChatDialogOpen, setClearChatDialogOpen] = useState(false);
  const [credentialStatuses, setCredentialStatuses] = useState<AiCredentialStatuses>(
    () => ({
      gemini: { stored: hasEncryptedAiKey("gemini"), unlocked: false },
      openrouter: { stored: hasEncryptedAiKey("openrouter"), unlocked: false },
      ollama: { stored: false, unlocked: false, ready: false },
      lmstudio: { stored: false, unlocked: false, ready: false },
    }),
  );
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [chatHydrated, setChatHydrated] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiStatus>(THINKING);
  const [streamingText, setStreamingText] = useState("");

  const [openRouterModels, setOpenRouterModels] = useState<OpenRouterModel[]>([]);
  const [openRouterModelsLoading, setOpenRouterModelsLoading] = useState(false);
  const [openRouterModelsError, setOpenRouterModelsError] = useState<string | null>(null);
  const [localModels, setLocalModels] = useState<
    Record<LocalAiProviderId, AiModel[]>
  >({ ollama: [], lmstudio: [] });
  const [localConnectionStatuses, setLocalConnectionStatuses] =
    useState<AiLocalConnectionStatuses>({
      ollama: { loading: false, ready: false, error: null },
      lmstudio: { loading: false, ready: false, error: null },
    });

  useEffect(() => {
    const nextStatuses: AiCredentialStatuses = {
      gemini: { stored: hasEncryptedAiKey("gemini"), unlocked: false },
      openrouter: { stored: hasEncryptedAiKey("openrouter"), unlocked: false },
      ollama: { stored: false, unlocked: false, ready: false },
      lmstudio: { stored: false, unlocked: false, ready: false },
    };
    for (const provider of ["gemini", "openrouter"] as const) {
      const key = loadAiKeyFromSession(provider);
      if (key) {
        apiKeysRef.current[provider] = key;
        nextStatuses[provider] = { ...nextStatuses[provider], unlocked: true };
      }
    }
    setCredentialStatuses(nextStatuses);
  }, []);

  const {
    diagram,
    selectedNodeId,
    selectedEdgeId,
    aiChatPinnedTableIds,
    removeAiChatPinnedTable,
    setAiChatPinnedTableIds,
    applyAiDiagramOperations,
    settings,
    updateSettings,
  } = useStore(
    useShallow((s) => {
      const d = s.selectedDiagramId
        ? s.diagramsMap.get(s.selectedDiagramId)
        : undefined;
      return {
        diagram: d,
        selectedNodeId: s.selectedNodeId,
        selectedEdgeId: s.selectedEdgeId,
        aiChatPinnedTableIds: s.aiChatPinnedTableIds,
        removeAiChatPinnedTable: s.removeAiChatPinnedTable,
        setAiChatPinnedTableIds: s.setAiChatPinnedTableIds,
        applyAiDiagramOperations: s.applyAiDiagramOperations,
        settings: s.settings,
        updateSettings: s.updateSettings,
      };
    }),
  );

  const pinnedTablesForChips = useMemo(() => {
    if (!diagram?.data.nodes?.length || !aiChatPinnedTableIds.length) return [];
    const byId = new Map(diagram.data.nodes.map((n) => [n.id, n]));
    const out: { id: string; label: string }[] = [];
    for (const id of aiChatPinnedTableIds) {
      const n = byId.get(id);
      if (n?.type === "table" && !n.data.isDeleted) {
        out.push({ id, label: n.data.label });
      }
    }
    return out;
  }, [diagram, aiChatPinnedTableIds]);

  useEffect(() => {
    if (!diagram?.data.nodes || aiChatPinnedTableIds.length === 0) return;
    const valid = new Set(
      diagram.data.nodes
        .filter((n) => n.type === "table" && !n.data.isDeleted)
        .map((n) => n.id),
    );
    const next = aiChatPinnedTableIds.filter((id) => valid.has(id));
    if (next.length !== aiChatPinnedTableIds.length) {
      setAiChatPinnedTableIds(next);
    }
  }, [diagram, aiChatPinnedTableIds, setAiChatPinnedTableIds]);

  const diagramId = diagram?.id;

  const activeProvider = settings.ai.activeProvider;
  const activeProviderLabel =
    activeProvider === "gemini"
      ? "Google Gemini"
      : activeProvider === "openrouter"
        ? "OpenRouter"
        : activeProvider === "ollama"
          ? "Ollama"
          : "LM Studio";
  const activeModel =
    activeProvider === "gemini"
      ? settings.ai.geminiModel
      : activeProvider === "openrouter"
        ? settings.ai.openRouterModel
        : activeProvider === "ollama"
          ? settings.ai.ollamaModel
          : settings.ai.lmStudioModel;
  const activeLocalProvider: LocalAiProviderId | null =
    activeProvider === "ollama" || activeProvider === "lmstudio"
      ? activeProvider
      : null;
  const activeLocalBaseUrl =
    activeProvider === "ollama"
      ? settings.ai.ollamaBaseUrl
      : settings.ai.lmStudioBaseUrl;
  const activeModels =
    activeProvider === "openrouter"
      ? openRouterModels
      : activeLocalProvider
        ? localModels[activeLocalProvider]
        : [];
  const activeFavorites =
    activeProvider === "openrouter"
      ? settings.ai.openRouterFavoriteModels
      : activeProvider === "ollama"
        ? settings.ai.ollamaFavoriteModels
        : settings.ai.lmStudioFavoriteModels;
  const activeCredentialStatus = credentialStatuses[activeProvider];
  const sessionUnlocked = activeCredentialStatus.unlocked;
  const storedKeyPresent = activeCredentialStatus.stored;

  const testLocalProvider = useCallback(
    async (provider: LocalAiProviderId, baseUrl: string) => {
      setLocalConnectionStatuses((current) => ({
        ...current,
        [provider]: { loading: true, ready: false, error: null },
      }));
      try {
        const models = await listLocalAiModels(provider, baseUrl);
        setLocalModels((current) => ({ ...current, [provider]: models }));
        const currentAiSettings = useStore.getState().settings.ai;
        const currentModel =
          provider === "ollama"
            ? currentAiSettings.ollamaModel
            : currentAiSettings.lmStudioModel;
        if (!models.some((model) => model.id === currentModel) && models[0]) {
          updateSettings(
            provider === "ollama"
               ? { ai: { ollamaModel: models[0].id } }
               : { ai: { lmStudioModel: models[0].id } },
          );
        }
        setLocalConnectionStatuses((current) => ({
          ...current,
          [provider]: {
            loading: false,
            ready: models.length > 0,
            error: models.length > 0 ? null : t("chat.errors.noLocalModels"),
          },
        }));
        setCredentialStatuses((current) => ({
          ...current,
          [provider]: { ...current[provider], ready: models.length > 0 },
        }));
      } catch (error) {
        const message = error instanceof Error ? error.message : t("chat.errors.localConnectFailed");
        setLocalConnectionStatuses((current) => ({
          ...current,
          [provider]: { loading: false, ready: false, error: message },
        }));
        setCredentialStatuses((current) => ({
          ...current,
          [provider]: { ...current[provider], ready: false },
        }));
      }
    },
    [t, updateSettings],
  );

  useEffect(() => {
    if (!activeLocalProvider) return;
    void testLocalProvider(activeLocalProvider, activeLocalBaseUrl);
  }, [activeLocalBaseUrl, activeLocalProvider, testLocalProvider]);

  useEffect(() => {
    if (activeProvider !== "openrouter") return;
    let cancelled = false;
    setOpenRouterModelsLoading(true);
    setOpenRouterModelsError(null);
     const modelOptions = apiKeysRef.current.openrouter
       ? { apiKey: apiKeysRef.current.openrouter }
       : {};
     void listOpenRouterModels(modelOptions)
      .then((models) => {
        if (cancelled) return;
        setOpenRouterModels(models);
        const selected = models.find((model) => model.id === settings.ai.openRouterModel);
        if (!selected && models[0]) {
          const preferred = models.find((model) => model.supportsStructuredOutputs) ?? models[0];
          updateSettings({ ai: { openRouterModel: preferred.id } });
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setOpenRouterModelsError(
            error instanceof Error ? error.message : t("chat.errors.openRouterModelsFailed"),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setOpenRouterModelsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeProvider, settings.ai.openRouterModel, t, updateSettings]);

  useEffect(() => {
    setChatHydrated(false);
    setMessages([]);
    if (diagramId == null) {
      setMessages([]);
      setChatHydrated(true);
      return;
    }
    let cancelled = false;
    void loadAiChatHistory(diagramId)
      .then((loaded) => {
        if (!cancelled) {
          setMessages(loaded);
          setChatHydrated(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMessages([]);
          setChatHydrated(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [diagramId]);

  useEffect(() => {
    if (!chatHydrated || diagramId == null) return;
    const t = window.setTimeout(() => {
      void saveAiChatHistory(diagramId, messages);
    }, 300);
    return () => window.clearTimeout(t);
  }, [chatHydrated, diagramId, messages]);

  useEffect(() => {
    if (!chatHydrated) return;
    if (messages.length === 0 && !sending) return;
    const id = requestAnimationFrame(() => {
      chatScrollEndRef.current?.scrollIntoView({
        behavior: sending ? "auto" : "smooth",
        block: "end",
      });
    });
    return () => cancelAnimationFrame(id);
  }, [chatHydrated, messages, sending, streamingText]);

  const pinnedLabelsPhrase = useMemo(
    () => pinnedTablesForChips.map((p) => `"${p.label}"`).join(", "),
    [pinnedTablesForChips],
  );

  // A big diagram is reduced to the tables relevant to the request, sized to the model.
  const activeContextLength =
    activeProvider === "gemini"
      ? GEMINI_CONTEXT_TOKENS
      : activeModels.find((model) => model.id === activeModel)?.contextLength ?? null;
  const historyCharacters = useMemo(
    () => messages.reduce((sum, message) => sum + message.content.length, 0),
    [messages],
  );
  const contextBudget = contextBudgetCharacters({
    contextLength: activeContextLength,
    local: activeLocalProvider !== null,
    reservedCharacters: DIAGRAM_ASSISTANT_INSTRUCTION.length + historyCharacters,
  });

  const diagramContext = useMemo(() => {
    if (!diagram) return "";
    return buildDiagramContext(
      diagram.data,
      diagram.dbType,
      selectedNodeId,
      selectedEdgeId,
      aiChatPinnedTableIds,
      { maxCharacters: contextBudget },
    );
  }, [
    diagram,
    selectedNodeId,
    selectedEdgeId,
    aiChatPinnedTableIds,
    contextBudget,
  ]);
  const contextStats =
    typeof diagramContext === "string" ? null : diagramContext.contextStats;

  const keyStatus = useMemo(() => {
    const providerName =
      activeProvider === "gemini"
        ? "Gemini"
        : activeProvider === "openrouter"
          ? "OpenRouter"
          : activeProvider === "ollama"
            ? "Ollama"
            : "LM Studio";
    if (activeLocalProvider) {
      const localStatus = localConnectionStatuses[activeLocalProvider];
      if (localStatus.loading) {
        return { label: t("chat.keyStatus.connecting"), variant: "outline" as const, className: "" };
      }
      if (localStatus.error) {
        return {
          label: t("chat.keyStatus.connectionError"),
          variant: "destructive" as const,
          className: "",
        };
      }
      return {
        label: localStatus.ready ? t("chat.keyStatus.connected") : t("chat.keyStatus.noModels"),
        variant: localStatus.ready ? ("default" as const) : ("secondary" as const),
        className: "",
      };
    }
    if (!storedKeyPresent) {
      return {
        label: t("chat.keyStatus.noKey", { provider: providerName }),
        variant: "secondary" as const,
        className:
          "border-transparent bg-muted text-muted-foreground hover:bg-muted",
      };
    }
    if (!sessionUnlocked) {
      return {
        label: t("chat.keyStatus.savedLocked"),
        variant: "outline" as const,
        className:
          "border-amber-500/35 bg-amber-500/[0.12] text-amber-950 dark:text-amber-100",
      };
    }
    return {
      label: t("chat.keyStatus.ready"),
      variant: "default" as const,
      className: "",
    };
  }, [
    activeLocalProvider,
    activeProvider,
    localConnectionStatuses,
    storedKeyPresent,
    sessionUnlocked,
    t,
  ]);

  const handleCredentialStatusChange = useCallback(
    (provider: AiProviderId, status: { stored: boolean; unlocked: boolean }) => {
      setCredentialStatuses((current) => ({ ...current, [provider]: status }));
    },
    [],
  );

  const handleProviderChange = useCallback(
    (provider: AiProviderId) => {
      updateSettings({ ai: { activeProvider: provider } });
    },
    [updateSettings],
  );

  const handleOpenRouterModelChange = useCallback(
    (model: string) => {
      updateSettings({ ai: { openRouterModel: model } });
    },
    [updateSettings],
  );

  const handleLocalModelChange = useCallback(
    (model: string) => {
      if (activeProvider === "ollama") {
        updateSettings({ ai: { ollamaModel: model } });
      } else if (activeProvider === "lmstudio") {
        updateSettings({ ai: { lmStudioModel: model } });
      }
    },
    [activeProvider, updateSettings],
  );

  const toggleOpenRouterFavorite = useCallback(
    (modelId: string) => {
      const favorites = settings.ai.openRouterFavoriteModels;
      updateSettings({
        ai: {
          openRouterFavoriteModels: favorites.includes(modelId)
            ? favorites.filter((id) => id !== modelId)
            : [...favorites, modelId],
        },
      });
    },
    [settings.ai.openRouterFavoriteModels, updateSettings],
  );

  const toggleLocalFavorite = useCallback(
    (modelId: string) => {
      if (activeProvider === "ollama") {
        const favorites = settings.ai.ollamaFavoriteModels;
        updateSettings({
          ai: {
            ollamaFavoriteModels: favorites.includes(modelId)
              ? favorites.filter((id) => id !== modelId)
              : [...favorites, modelId],
          },
        });
      } else if (activeProvider === "lmstudio") {
        const favorites = settings.ai.lmStudioFavoriteModels;
        updateSettings({
          ai: {
            lmStudioFavoriteModels: favorites.includes(modelId)
              ? favorites.filter((id) => id !== modelId)
              : [...favorites, modelId],
          },
        });
      }
    },
    [
      activeProvider,
      settings.ai.lmStudioFavoriteModels,
      settings.ai.ollamaFavoriteModels,
      updateSettings,
    ],
  );

  const clearChat = useCallback(async () => {
    if (diagramId == null) return;
    try {
      await clearAiChatHistory(diagramId);
      setMessages([]);
      setClearChatDialogOpen(false);
      showSuccess(t("chat.toast.cleared"));
    } catch (error) {
      console.error(error);
      showError(t("chat.toast.clearFailed"));
    }
  }, [diagramId, t]);

  const sendMessage = useCallback(async () => {
    const text = draft.trim();
    if (!text || !diagram) return;
    if (isLocked) {
      showError(t("chat.toast.locked"));
      return;
    }
    const key = apiKeysRef.current[activeProvider];
    if (!activeLocalProvider && !key) {
      showError(t("chat.toast.addKey", { provider: activeProvider === "gemini" ? "Gemini" : "OpenRouter" }));
      setProvidersDialogOpen(true);
      return;
    }
    if (!activeModel) {
      showError(t("chat.toast.chooseModel"));
      return;
    }

    setDraft("");
    const userMessage = text;
    setMessages((m) => [...m, { role: "user", content: userMessage }]);
    setSending(true);
    setAiStatus({ key: "generating" });
    setStreamingText("");
    // Stop aborts the provider request; nothing is applied after it.
    const controller = new AbortController();
    abortRef.current = controller;
    const stopped = () => controller.signal.aborted;
    const abortable = <T,>(promise: Promise<T>) =>
      new Promise<T>((resolve, reject) => {
        if (stopped()) return reject(new DOMException("Stopped", "AbortError"));
        controller.signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")), { once: true });
        promise.then(resolve, reject);
      });

    try {
      const history: { role: "user" | "model"; text: string }[] =
        messages.map((msg) => ({
          role: msg.role,
          text: msg.content,
        }));

       const scopeHint =
         pinnedLabelsPhrase.length > 0
           ? `The user scoped this chat to these tables: ${pinnedLabelsPhrase}, including their diagram neighbors (see aiChatTarget in the JSON). Prefer coordinated schema updates across that subgraph when relevant.\n\n`
           : "";
       const requestContext = buildDiagramContext(
         diagram.data,
         diagram.dbType,
         selectedNodeId,
         selectedEdgeId,
         aiChatPinnedTableIds,
         {
           focusText: userMessage,
           maxCharacters: contextBudgetCharacters({
             contextLength: activeContextLength,
             local: activeLocalProvider !== null,
             reservedCharacters: DIAGRAM_ASSISTANT_INSTRUCTION.length + historyCharacters + userMessage.length,
           }),
         },
       );
       const requestContextJson = diagramContextToPromptJson(requestContext);

       const augmentedUser = `${userMessage}

${scopeHint}Below is the live diagram snapshot — use it as the only source of truth for ids and column types. If "editorFocus" or "aiChatTarget" is set, treat them as intent anchors when the message is underspecified.

Current diagram (JSON):
${requestContextJson}`;

       let streamedChars = 0;
       const handleStreamText = (chunk: string) => {
         if (stopped()) return;
         streamedChars += chunk.length;
         setStreamingText((current) => current + chunk);
         setAiStatus({ key: "generatingChars", values: { chars: formatNumber(streamedChars) } });
       };
       const requestModel = (requestMessage: string) =>
         retryAiRequest(
           () =>
             activeProvider === "gemini"
               ? callGeminiDiagramAssistant({
                   apiKey: key!,
                   model: activeModel,
                   systemInstruction: DIAGRAM_ASSISTANT_INSTRUCTION,
                   history,
                   userMessage: requestMessage,
                   onText: handleStreamText,
                   signal: controller.signal,
                 })
               : activeProvider === "openrouter"
                 ? callOpenRouterDiagramAssistant({
                     apiKey: key!,
                     model: activeModel,
                     supportsResponseFormat:
                       openRouterModels.find((model) => model.id === activeModel)
                         ?.supportsResponseFormat ?? false,
                     systemInstruction: DIAGRAM_ASSISTANT_INSTRUCTION,
                     history,
                     userMessage: requestMessage,
                     onText: handleStreamText,
                     signal: controller.signal,
                   })
                 : callLocalDiagramAssistant({
                     provider: activeLocalProvider!,
                     baseUrl: activeLocalBaseUrl,
                     model: activeModel,
                     systemInstruction: DIAGRAM_ASSISTANT_INSTRUCTION,
                     history,
                     userMessage: requestMessage,
                     onText: handleStreamText,
                     signal: controller.signal,
                   }),
           {
             onRetry: (attempt) => {
               setStreamingText("");
               setAiStatus({ key: "retrying", values: { attempt, max: MAX_PROVIDER_ATTEMPTS } });
             },
           },
         );

       let requestMessage = augmentedUser;
       let rawText = "";
       let parsed: unknown = null;
       let applyResult: ReturnType<typeof applyAiDiagramOperations> | null = null;
       // `lastError` goes into the chat history (English, like the model's own text); the toast
       // shows a translated sentence, with a validation message from the patch checks as detail.
       let lastError = "Model did not return a valid patch.";
       let lastErrorToast: { title: string; detail?: string } = { title: t("chat.errors.invalidPatch") };

       for (let attempt = 0; attempt <= MAX_PATCH_REPAIR_ATTEMPTS; attempt++) {
         streamedChars = 0;
         setStreamingText("");
         if (attempt > 0) {
           setAiStatus({ key: "repairing", values: { attempt, max: MAX_PATCH_REPAIR_ATTEMPTS } });
         }
         rawText = await abortable(requestModel(requestMessage));
         if (stopped()) throw new DOMException("Stopped", "AbortError");

         try {
           parsed = parseModelJson(rawText);
         } catch {
           lastError = "Model did not return valid JSON.";
           lastErrorToast = { title: t("chat.errors.invalidJson") };
           if (attempt === MAX_PATCH_REPAIR_ATTEMPTS) break;
           requestMessage = `${augmentedUser}

CORRECTION REQUIRED:
The previous response was not valid JSON. Return one top-level JSON object with summary and operations only. Do not use markdown fences.

Previous response:
${rawText.slice(0, 4000)}`;
           continue;
         }

         setAiStatus({ key: "validating" });
         if (stopped()) throw new DOMException("Stopped", "AbortError");
         applyResult = applyAiDiagramOperations(parsed);
         if (applyResult.ok || applyResult.stage === "precondition") break;

         lastError = applyResult.error;
         lastErrorToast = { title: t("chat.toast.notApplied"), detail: applyResult.error };
         if (attempt === MAX_PATCH_REPAIR_ATTEMPTS) break;
         const operationDetails =
           applyResult.operationIndex !== undefined
             ? `Operation ${applyResult.operationIndex + 1} failed after ${applyResult.appliedOperations ?? 0} earlier operation(s).`
             : "The proposed patch failed validation.";
         requestMessage = `${augmentedUser}

CORRECTION REQUIRED:
${operationDetails}
${applyResult.error}
No changes were committed. Return a complete corrected patch, not only the failed operation.

Previous response:
${rawText.slice(0, 4000)}`;
       }

       if (!applyResult?.ok) {
         if (lastErrorToast.detail) toast.error(lastErrorToast.title, { description: lastErrorToast.detail });
         else showError(lastErrorToast.title);
         const summary =
           typeof parsed === "object" &&
           parsed !== null &&
           "summary" in parsed &&
           typeof (parsed as { summary?: unknown }).summary === "string"
             ? (parsed as { summary: string }).summary
             : null;
         const rawOutput =
           !applyResult && rawText
             ? `\n\nRaw output:\n\n\`\`\`\n${rawText.slice(0, 2000)}${rawText.length > 2000 ? "\n..." : ""}\n\`\`\``
             : "";
         setMessages((m) => [
           ...m,
           {
             role: "model",
             content:
               (summary ? `${summary}\n\n` : "") +
               `**Changes were not applied:** ${lastError}${rawOutput}`,
           },
         ]);
         return;
       }

       const opCount =
        parsed &&
        typeof parsed === "object" &&
        parsed !== null &&
        "operations" in parsed &&
        Array.isArray((parsed as { operations: unknown }).operations)
          ? (parsed as { operations: unknown[] }).operations.length
          : 0;

      const appliedSummary = applyResult.summary?.trim();
      const appliedNote =
        appliedSummary ??
        (opCount === 0
          ? "No diagram changes in this response."
          : "Changes applied to the diagram.");

      setMessages((m) => [
        ...m,
        { role: "model", content: appliedNote || "Done." },
      ]);
      if (opCount > 0) {
        // The whole patch is one undo step.
        showUndoable(t("chat.toast.updated", { count: opCount }), undo);
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        setMessages((m) => [...m, { role: "model", content: "Stopped. No changes were made." }]);
        return;
      }
      console.error(e);
      const msg = e instanceof Error ? e.message : "Request failed.";
      if (e instanceof Error) toast.error(t("chat.toast.requestFailed"), { description: e.message });
      else showError(t("chat.toast.requestFailed"));
      setMessages((m) => [
        ...m,
        {
          role: "model",
          content: `Request failed: ${msg}`,
        },
      ]);
      } finally {
        abortRef.current = null;
        setSending(false);
        setAiStatus(THINKING);
        setStreamingText("");
      }
  }, [
    draft,
    diagram,
    activeContextLength,
    historyCharacters,
    isLocked,
    messages,
    selectedNodeId,
    selectedEdgeId,
    aiChatPinnedTableIds,
    applyAiDiagramOperations,
    pinnedLabelsPhrase,
    activeModel,
    activeProvider,
    openRouterModels,
    activeLocalBaseUrl,
    activeLocalProvider,
    t,
  ]);

  if (!diagram) return null;

  const localReady = activeLocalProvider
    ? localConnectionStatuses[activeLocalProvider].ready
    : false;
  const providerReady = activeLocalProvider ? localReady : sessionUnlocked;
  const canSend =
    !isLocked && !sending && draft.trim().length > 0 && providerReady;

  const providerControls = (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <Select
        value={activeProvider}
        onValueChange={(value) => handleProviderChange(value as AiProviderId)}
      >
        <SelectTrigger className="h-8 w-[7.5rem] px-2.5 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="gemini">{PROVIDER_LABELS.gemini}</SelectItem>
          <SelectItem value="openrouter">{PROVIDER_LABELS.openrouter}</SelectItem>
          <SelectItem value="ollama">{PROVIDER_LABELS.ollama}</SelectItem>
          <SelectItem value="lmstudio">{PROVIDER_LABELS.lmstudio}</SelectItem>
        </SelectContent>
      </Select>
      {activeProvider !== "gemini" ? (
        <AiModelPicker
          models={activeModels}
          value={activeModel}
          favorites={activeFavorites}
          loading={
            activeProvider === "openrouter"
              ? openRouterModelsLoading
              : activeLocalProvider
                ? localConnectionStatuses[activeLocalProvider].loading
                : false
          }
          error={
            activeProvider === "openrouter"
              ? openRouterModelsError
              : activeLocalProvider
                ? localConnectionStatuses[activeLocalProvider].error
                : null
          }
          onValueChange={
            activeProvider === "openrouter"
              ? handleOpenRouterModelChange
              : handleLocalModelChange
          }
          onToggleFavorite={
            activeProvider === "openrouter"
              ? toggleOpenRouterFavorite
              : toggleLocalFavorite
          }
        />
      ) : (
        <Badge
          variant="outline"
          className="max-w-[12rem] truncate border-border/80 font-mono text-xs font-normal text-muted-foreground"
          title={activeModel || GEMINI_DIAGRAM_MODEL}
        >
          {activeModel || GEMINI_DIAGRAM_MODEL}
        </Badge>
      )}
      {contextStats && (
        <Badge
          variant="outline"
          className={cn(
            "border-border/80 text-xs font-normal text-muted-foreground",
            contextStats.truncated &&
              "border-amber-500/40 text-amber-700 dark:text-amber-300",
          )}
          title={
            contextStats.truncated
              ? t("chat.context.truncated", {
                  included: contextStats.includedTables,
                  summaries: contextStats.summaryTables,
                  nameOnly: contextStats.nameOnlyTables,
                  total: contextStats.totalTables,
                  tokens: formatNumber(contextStats.estimatedTokens),
                  sourceTokens: formatNumber(contextStats.sourceEstimatedTokens),
                })
              : t("chat.context.allSent", {
                  count: contextStats.totalTables,
                  tokens: formatNumber(contextStats.estimatedTokens),
                })
          }
        >
          {contextStats.truncated
            ? t("chat.context.badgeTruncated", {
                tokens: formatNumber(contextStats.estimatedTokens),
                sourceTokens: formatNumber(contextStats.sourceEstimatedTokens),
                count: contextStats.includedTables + contextStats.summaryTables,
              })
            : t("chat.context.badge", { tokens: formatNumber(contextStats.estimatedTokens) })}
        </Badge>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        onClick={() => setClearChatDialogOpen(true)}
        disabled={messages.length === 0 || sending}
        aria-label={t("chat.newChat")}
        title={t("chat.newChat")}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );

  let textareaPlaceholder = t("chat.placeholder.default");
  if (isLocked) {
    textareaPlaceholder = t("chat.placeholder.locked");
  } else if (!providerReady) {
    textareaPlaceholder = activeLocalProvider
      ? t("chat.placeholder.connectLocal")
      : t("chat.placeholder.unlockKey");
  } else if (pinnedTablesForChips.length === 1) {
    const label = pinnedTablesForChips.at(0)?.label ?? t("chat.placeholder.pinnedFallback");
    textareaPlaceholder = t("chat.placeholder.pinnedOne", { name: label });
  } else if (pinnedTablesForChips.length > 1) {
    textareaPlaceholder = t("chat.placeholder.pinnedMany");
  }

  const messageList = (
    <div className="min-w-0 space-y-4 p-4 pb-6">
      {messages.length === 0 && !sending ? (
        <div className="rounded-2xl border border-dashed bg-muted/20 px-4 py-10 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted/80 text-muted-foreground">
            <Bot className="h-6 w-6" />
          </div>
          <p className="text-sm font-medium text-foreground">
            {t("chat.empty.title")}
          </p>
          <p className="mx-auto mt-1 max-w-[240px] text-xs text-muted-foreground leading-relaxed">
            <Trans
              t={t}
              i18nKey="chat.empty.example"
              components={{ mono: <span className="font-mono text-xs" /> }}
            />
          </p>
          {!providerReady && (
            <Button
              type="button"
              size="sm"
              className="mt-4"
               onClick={() => setProvidersDialogOpen(true)}
            >
              {activeLocalProvider ? t("chat.empty.connectProvider") : t("chat.empty.addApiKey")}
            </Button>
          )}
        </div>
      ) : (
        <>
          {messages.map((msg, i) => (
            <div
              key={i}
              className={cn(
                "flex gap-2.5",
                msg.role === "user" ? "flex-row-reverse" : "flex-row",
              )}
            >
              <div
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                  msg.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {msg.role === "user" ? (
                  <User className="h-4 w-4" />
                ) : (
                  <Bot className="h-4 w-4" />
                )}
              </div>
              <div
                dir="auto"
                className={cn(
                  "min-w-0 max-w-full overflow-hidden rounded-2xl px-3.5 py-2.5 text-sm shadow-sm break-words [overflow-wrap:anywhere]",
                  variant === "floating"
                    ? "max-w-[min(100%,26rem)]"
                    : "max-w-[min(100%,20rem)]",
                  msg.role === "user"
                    ? "bg-primary text-primary-foreground rounded-se-md"
                    : "border bg-card rounded-ss-md prose prose-sm dark:prose-invert max-w-none prose-p:my-1 prose-headings:my-2 prose-pre:max-w-full prose-pre:overflow-x-auto prose-li:[overflow-wrap:anywhere]",
                )}
              >
                {msg.role === "model" ? (
                  <Markdown remarkPlugins={[remarkGfm]}>{localizeAppMessage(msg.content, t)}</Markdown>
                ) : (
                  <p className="whitespace-pre-wrap break-words leading-relaxed">
                    {msg.content}
                  </p>
                )}
              </div>
            </div>
          ))}
          {sending && (
            <AiChatThinkingIndicator
              status={"values" in aiStatus ? t(`chat.status.${aiStatus.key}`, aiStatus.values) : t(`chat.status.${aiStatus.key}`)}
              text={streamingText}
            />
          )}
          <div
            ref={chatScrollEndRef}
            className="h-px w-full shrink-0"
            aria-hidden
          />
        </>
      )}
    </div>
  );

  return (
    <>
      <AiProvidersDialog
        open={providersDialogOpen}
        onOpenChange={setProvidersDialogOpen}
        apiKeysRef={apiKeysRef}
        statuses={credentialStatuses}
        onStatusChange={handleCredentialStatusChange}
        aiSettings={settings.ai}
        onAiSettingsChange={(next) => updateSettings({ ai: next })}
        localConnectionStatuses={localConnectionStatuses}
        onTestLocalProvider={testLocalProvider}
      />
      <AlertDialog
        open={clearChatDialogOpen}
        onOpenChange={setClearChatDialogOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("chat.clearDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("chat.clearDialog.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common:actions.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void clearChat()}>
              {t("chat.clearDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="flex h-full min-h-0 flex-col">
        {variant === "floating" ? (
          <>
            <div className="shrink-0 border-b bg-gradient-to-b from-primary/[0.06] to-transparent px-2 py-2 sm:px-3">
              <div className="flex min-w-0 items-center gap-1">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/15">
                  <Sparkles className="h-4 w-4" aria-hidden />
                </div>
                <h2 className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight">
                  {t("chat.title")}
                </h2>
                <Badge
                  variant={keyStatus.variant}
                  className={cn(
                    "shrink-0 px-1.5 py-0 text-xs font-normal",
                    keyStatus.className,
                  )}
                >
                  {keyStatus.label}
                </Badge>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0 text-muted-foreground"
                      aria-label={t("chat.header.privacyLabel")}
                    >
                      <CircleHelp className="h-4 w-4" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    side="bottom"
                    className="w-80 max-w-[min(22rem,calc(100vw-2rem))] space-y-3 text-xs"
                  >
                    <div>
                      <p className="mb-1 font-medium text-foreground">{t("chat.header.model")}</p>
                      <p
                        className="break-all font-mono text-xs text-muted-foreground"
                         title={activeModel || GEMINI_DIAGRAM_MODEL}
                       >
                         {activeModel || GEMINI_DIAGRAM_MODEL}
                      </p>
                    </div>
                     <p className="leading-relaxed text-muted-foreground">
                       {t("chat.header.poweredByFull", { provider: activeProviderLabel })}
                     </p>
                    <div className="border-t pt-3">
                      <p className="mb-1.5 font-medium text-foreground">
                        {t("chat.header.accuracyTitle")}
                      </p>
                      <p className="leading-relaxed text-muted-foreground">
                        {t("chat.header.accuracy")}
                      </p>
                    </div>
                    <div>
                      <p className="mb-1.5 font-medium text-foreground">
                        {t("chat.header.historyTitle")}
                      </p>
                      <p className="leading-relaxed text-muted-foreground">
                        {t("chat.header.history")}
                      </p>
                    </div>
                  </PopoverContent>
                </Popover>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0"
                   onClick={() => setProvidersDialogOpen(true)}
                  aria-label={t("chat.header.keySettings")}
                >
                  <Settings2 className="h-4 w-4" />
                </Button>
                {storedKeyPresent && !sessionUnlocked ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-amber-600 dark:text-amber-400"
                     onClick={() => setProvidersDialogOpen(true)}
                    aria-label={t("chat.header.unlockKey")}
                  >
                    <Lock className="h-4 w-4" />
                  </Button>
                ) : null}
                {onRequestClose ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                    onClick={onRequestClose}
                    aria-label={t("chat.header.close")}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                 ) : null}
               </div>
             </div>
             <div className="border-t px-2 py-2 sm:px-3">{providerControls}</div>
             <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {messageList}
            </div>
          </>
        ) : (
          <>
            <div className="shrink-0 border-b bg-gradient-to-b from-primary/[0.06] to-transparent px-4 py-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
                  <Sparkles className="h-5 w-5" aria-hidden />
                </div>
                <div className="min-w-0 flex-1 space-y-2 pe-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold tracking-tight">
                      {t("chat.title")}
                    </h2>
                    <Badge
                      variant={keyStatus.variant}
                      className={cn("font-normal", keyStatus.className)}
                    >
                      {keyStatus.label}
                    </Badge>
                    <Badge
                      variant="outline"
                      className="max-w-[14rem] truncate border-border/80 font-mono text-xs font-normal text-muted-foreground"
                       title={activeModel || GEMINI_DIAGRAM_MODEL}
                       aria-label={t("chat.header.modelLabel", { model: activeModel || GEMINI_DIAGRAM_MODEL })}
                    >
                       {activeModel || GEMINI_DIAGRAM_MODEL}
                    </Badge>
                  </div>
                   <p className="text-xs leading-snug text-muted-foreground">
                     {t("chat.header.poweredByShort", { provider: activeProviderLabel })}
                   </p>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-8 gap-1.5 text-xs"
                       onClick={() => setProvidersDialogOpen(true)}
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                       {t("chat.header.providers")}
                    </Button>
                    {storedKeyPresent && !sessionUnlocked && (
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                         onClick={() => setProvidersDialogOpen(true)}
                      >
                        <Lock className="h-3.5 w-3.5" />
                        {t("chat.header.unlock")}
                      </Button>
                    )}
                  </div>
                </div>
                {onRequestClose ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0 text-muted-foreground hover:text-foreground"
                    onClick={onRequestClose}
                    aria-label={t("chat.header.close")}
                  >
                    <X className="h-4 w-4" />
                  </Button>
               ) : null}
               </div>
             </div>
             <div className="border-t px-4 py-2">{providerControls}</div>
             <ScrollArea className="h-0 min-h-0 flex-1">
              {messageList}
            </ScrollArea>
          </>
        )}

        <div className="shrink-0 border-t bg-card/80 p-3 backdrop-blur-sm">
          {pinnedTablesForChips.length > 0 && (
            <div className="mb-2 space-y-2">
              <div className="flex flex-wrap gap-2">
                {pinnedTablesForChips.map(({ id: tableId, label }) => (
                  <div
                    key={tableId}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/40 ps-2.5 text-xs shadow-sm"
                  >
                    <Sparkles
                      className="h-3 w-3 shrink-0 text-primary"
                      aria-hidden
                    />
                    <span className="truncate font-medium">{label}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0 rounded-full"
                      onClick={() => removeAiChatPinnedTable(tableId)}
                      aria-label={t("chat.composer.removePinned", { name: label })}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
              <p className="text-xs leading-snug text-muted-foreground">
                {t("chat.composer.scopeHint")}
              </p>
            </div>
          )}
          <div
            className={cn(
              "flex gap-2 rounded-2xl border bg-background p-2 shadow-sm ring-offset-background focus-within:ring-2 focus-within:ring-ring/30",
              isLocked && "opacity-60",
            )}
          >
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={textareaPlaceholder}
               disabled={isLocked || sending || !providerReady}
              className="min-h-[44px] max-h-32 flex-1 resize-none border-0 bg-transparent px-2 py-2 text-sm shadow-none focus-visible:ring-0"
              rows={2}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
            />
            {sending ? (
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="h-11 w-11 shrink-0 rounded-xl"
                onClick={() => abortRef.current?.abort()}
                aria-label={t("chat.composer.stop")}
                title={t("chat.composer.stopTitle")}
              >
                <Square className="h-4 w-4 fill-current" />
              </Button>
            ) : (
              <Button
                type="button"
                size="icon"
                disabled={!canSend}
                className="h-11 w-11 shrink-0 rounded-xl"
                onClick={() => void sendMessage()}
                aria-label={t("chat.composer.send")}
              >
                <SendHorizontal className="h-5 w-5" />
              </Button>
            )}
          </div>
          <p className="mt-2 text-center text-xs text-muted-foreground">
            {t("chat.composer.hint", { send: SEND_KEY, newline: NEWLINE_KEYS })}
          </p>
        </div>
      </div>
    </>
  );
}
