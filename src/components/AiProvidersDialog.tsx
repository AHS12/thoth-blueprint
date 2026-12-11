import {
  clearAiKeySession,
  clearEncryptedAiKey,
  decryptAiKey,
  saveAiKeyToSession,
  saveEncryptedAiKey,
} from "@/lib/ai/aiCredentialStorage";
import type {
  AiProviderId,
  AiSettings,
} from "@/lib/types";
import {
  LOCAL_AI_DEFAULT_URLS,
  type LocalAiProviderId,
} from "@/lib/ai/aiProviderTypes";
import { showError, showSuccess } from "@/utils/toast";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Check, ExternalLink, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { ASSISTANT_SETUP_URL } from "@/lib/reportIssue";
import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from "react";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export interface AiCredentialStatus {
  stored: boolean;
  unlocked: boolean;
  ready?: boolean;
}

export type AiCredentialStatuses = Record<AiProviderId, AiCredentialStatus>;
export interface AiLocalConnectionStatus {
  loading: boolean;
  ready: boolean;
  error: string | null;
}
export type AiLocalConnectionStatuses = Record<LocalAiProviderId, AiLocalConnectionStatus>;
export type AiApiKeysRef = MutableRefObject<
  Record<AiProviderId, string | null>
>;

const PROVIDERS: Array<{
  id: AiProviderId;
  kind: "cloud" | "local";
  /** Product name, shown as it is in every language. */
  name: string;
  keyUrl?: string;
}> = [
  {
    id: "gemini",
    kind: "cloud",
    name: "Google Gemini",
    keyUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "openrouter",
    kind: "cloud",
    name: "OpenRouter",
    keyUrl: "https://openrouter.ai/keys",
  },
  {
    id: "ollama",
    kind: "local",
    name: "Ollama",
  },
  {
    id: "lmstudio",
    kind: "local",
    name: "LM Studio",
  },
];

interface AiProvidersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apiKeysRef: AiApiKeysRef;
  statuses: AiCredentialStatuses;
  onStatusChange: (provider: AiProviderId, status: AiCredentialStatus) => void;
  aiSettings: AiSettings;
  onAiSettingsChange: (settings: Partial<AiSettings>) => void;
  localConnectionStatuses: AiLocalConnectionStatuses;
  onTestLocalProvider: (
    provider: LocalAiProviderId,
    baseUrl: string,
  ) => Promise<void>;
}

export function AiProvidersDialog({
  open,
  onOpenChange,
  apiKeysRef,
  statuses,
  onStatusChange,
  aiSettings,
  onAiSettingsChange,
  localConnectionStatuses,
  onTestLocalProvider,
}: AiProvidersDialogProps) {
  const { t } = useTranslation(["ai", "common"]);
  const [selectedProvider, setSelectedProvider] = useState<AiProviderId>(
    "gemini",
  );
  const [apiKey, setApiKey] = useState("");
  const [passphraseSave, setPassphraseSave] = useState("");
  const [passphraseUnlock, setPassphraseUnlock] = useState("");
  const [localBaseUrl, setLocalBaseUrl] = useState("");

  const provider = useMemo(
    () => PROVIDERS.find((item) => item.id === selectedProvider) ?? PROVIDERS[0]!,
    [selectedProvider],
  );
  const status = statuses[selectedProvider];
  const isLocal = provider.kind === "local";
  const localProvider = isLocal ? (selectedProvider as LocalAiProviderId) : null;
  const localStatus = localProvider
    ? localConnectionStatuses[localProvider]
    : null;

  const getLocalBaseUrl = useCallback(
    (id: LocalAiProviderId) =>
      id === "ollama" ? aiSettings.ollamaBaseUrl : aiSettings.lmStudioBaseUrl,
    [aiSettings.lmStudioBaseUrl, aiSettings.ollamaBaseUrl],
  );

  useEffect(() => {
    if (!open) {
      setApiKey("");
      setPassphraseSave("");
      setPassphraseUnlock("");
      setLocalBaseUrl("");
    }
  }, [open]);

  useEffect(() => {
    if (isLocal && localProvider) {
      setLocalBaseUrl(getLocalBaseUrl(localProvider));
    }
  }, [getLocalBaseUrl, isLocal, localProvider]);

  const selectProvider = (next: AiProviderId) => {
    setSelectedProvider(next);
    setApiKey("");
    setPassphraseSave("");
    setPassphraseUnlock("");
    if (next === "ollama" || next === "lmstudio") {
      setLocalBaseUrl(getLocalBaseUrl(next));
    } else {
      setLocalBaseUrl("");
    }
  };

  const handleSaveLocal = useCallback(async () => {
    if (!localProvider) return;
    const fallback = LOCAL_AI_DEFAULT_URLS[localProvider];
    const nextUrl = localBaseUrl.trim() || fallback;
    onAiSettingsChange(
      localProvider === "ollama"
        ? { ollamaBaseUrl: nextUrl }
        : { lmStudioBaseUrl: nextUrl },
    );
    await onTestLocalProvider(localProvider, nextUrl);
  }, [localBaseUrl, localProvider, onAiSettingsChange, onTestLocalProvider]);

  const handleSave = useCallback(async () => {
    const key = apiKey.trim();
    if (!key || !passphraseSave) {
      showError(t("providers.toast.enterKeyAndPassphrase"));
      return;
    }
    try {
      await saveEncryptedAiKey(selectedProvider, key, passphraseSave);
      saveAiKeyToSession(selectedProvider, key);
      apiKeysRef.current[selectedProvider] = key;
      onStatusChange(selectedProvider, { stored: true, unlocked: true });
      showSuccess(t("providers.toast.saved", { provider: provider.name }));
      onOpenChange(false);
    } catch (error) {
      console.error(error);
      showError(t("providers.toast.saveFailed"));
    }
  }, [
    apiKey,
    apiKeysRef,
    onOpenChange,
    onStatusChange,
    passphraseSave,
    provider.name,
    selectedProvider,
    t,
  ]);

  const handleUnlock = useCallback(async () => {
    if (!passphraseUnlock) {
      showError(t("providers.toast.enterPassphrase"));
      return;
    }
    try {
      const key = await decryptAiKey(selectedProvider, passphraseUnlock);
      saveAiKeyToSession(selectedProvider, key);
      apiKeysRef.current[selectedProvider] = key;
      onStatusChange(selectedProvider, { stored: true, unlocked: true });
      showSuccess(t("providers.toast.unlocked", { provider: provider.name }));
      onOpenChange(false);
    } catch (error) {
      console.error(error);
      if (error instanceof Error && error.message) {
        toast.error(t("providers.toast.unlockFailed"), { description: error.message });
      } else {
        showError(t("providers.toast.unlockFailed"));
      }
    }
  }, [
    apiKeysRef,
    onOpenChange,
    onStatusChange,
    passphraseUnlock,
    provider.name,
    selectedProvider,
    t,
  ]);

  const handleLock = useCallback(() => {
    clearAiKeySession(selectedProvider);
    apiKeysRef.current[selectedProvider] = null;
    onStatusChange(selectedProvider, { ...status, unlocked: false });
    showSuccess(t("providers.toast.locked", { provider: provider.name }));
    onOpenChange(false);
  }, [
    apiKeysRef,
    onOpenChange,
    onStatusChange,
    provider.name,
    selectedProvider,
    status,
    t,
  ]);

  const handleRemove = useCallback(() => {
    clearEncryptedAiKey(selectedProvider);
    apiKeysRef.current[selectedProvider] = null;
    onStatusChange(selectedProvider, { stored: false, unlocked: false });
    showSuccess(t("providers.toast.removed", { provider: provider.name }));
    onOpenChange(false);
  }, [
    apiKeysRef,
    onOpenChange,
    onStatusChange,
    provider.name,
    selectedProvider,
    t,
  ]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Fixed height: switching provider doesn't resize the dialog; the middle scrolls. */}
      <DialogContent className="flex h-[min(680px,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <div className="shrink-0 border-b bg-muted/40 px-6 py-4">
          <DialogHeader className="space-y-1 text-start">
            <DialogTitle>{t("providers.title")}</DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              {t("providers.description")}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-2 gap-2">
            {PROVIDERS.map((item) => {
              const itemStatus = statuses[item.id];
              const itemLocalStatus =
                item.kind === "local"
                  ? localConnectionStatuses[item.id as LocalAiProviderId]
                  : null;
              const active = item.id === selectedProvider;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`rounded-lg border p-3 text-start transition-colors ${
                    active
                      ? "border-primary bg-primary/[0.06] ring-1 ring-primary/20"
                      : "hover:bg-muted/50"
                  }`}
                  onClick={() => selectProvider(item.id)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{item.name}</span>
                    {active ? <Check className="h-4 w-4 text-primary" /> : null}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    {t(`providers.descriptions.${item.id}`)}
                  </p>
                  <span className="mt-2 inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                    {itemLocalStatus?.ready || itemStatus.unlocked ? (
                      <ShieldCheck className="h-3 w-3 text-emerald-600" />
                    ) : itemLocalStatus?.error || itemStatus.stored ? (
                      <Lock className="h-3 w-3 text-amber-600" />
                    ) : (
                      <KeyRound className="h-3 w-3" />
                    )}
                    {itemLocalStatus?.ready
                      ? t("providers.status.connected")
                      : itemLocalStatus?.error
                        ? t("providers.status.connectionError")
                        : itemStatus.unlocked
                      ? t("providers.status.ready")
                      : itemStatus.stored
                        ? t("providers.status.savedLocked")
                        : t("providers.status.notConfigured")}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-medium">{provider.name}</h3>
              {isLocal ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("providers.noKeyNeeded")}
                </p>
              ) : provider.keyUrl ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  <a
                    href={provider.keyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground"
                  >
                    {t("providers.getKey")}
                    <ExternalLink className="h-3 w-3" aria-hidden />
                  </a>
                </p>
              ) : null}
            </div>

            {isLocal ? (
              <div className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor={`${selectedProvider}-url`}>{t("providers.localUrl")}</Label>
                  <Input
                    id={`${selectedProvider}-url`}
                    type="url"
                    autoComplete="url"
                    placeholder={
                      localProvider ? LOCAL_AI_DEFAULT_URLS[localProvider] : LOCAL_AI_DEFAULT_URLS.lmstudio
                    }
                    value={localBaseUrl}
                    onChange={(event) => setLocalBaseUrl(event.target.value)}
                  />
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {localProvider === "ollama"
                      ? t("providers.ollamaHint", { url: LOCAL_AI_DEFAULT_URLS.ollama })
                      : t("providers.lmStudioHint", { url: LOCAL_AI_DEFAULT_URLS.lmstudio })}{" "}
                    <a
                      href={ASSISTANT_SETUP_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground"
                    >
                      {t("providers.setupGuide")}
                      <ExternalLink className="h-3 w-3" aria-hidden />
                    </a>
                  </p>
                </div>
                {localStatus?.error ? (
                  <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                    {localStatus.error}
                  </p>
                ) : null}
              </div>
            ) : !status.stored ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor={`${selectedProvider}-key`}>{t("providers.apiKey")}</Label>
                  <Input
                    id={`${selectedProvider}-key`}
                    type="password"
                    autoComplete="off"
                    placeholder={t("providers.apiKeyPlaceholder")}
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${selectedProvider}-pass-new`}>{t("providers.passphrase")}</Label>
                  <Input
                    id={`${selectedProvider}-pass-new`}
                    type="password"
                    autoComplete="new-password"
                    placeholder={t("providers.passphraseNewPlaceholder")}
                    value={passphraseSave}
                    onChange={(event) => setPassphraseSave(event.target.value)}
                  />
                </div>
              </div>
            ) : !status.unlocked ? (
              <div className="space-y-2">
                <Label htmlFor={`${selectedProvider}-pass-unlock`}>{t("providers.passphrase")}</Label>
                <Input
                  id={`${selectedProvider}-pass-unlock`}
                  type="password"
                  autoComplete="current-password"
                  placeholder={t("providers.passphraseUnlockPlaceholder")}
                  value={passphraseUnlock}
                  onChange={(event) => setPassphraseUnlock(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void handleUnlock();
                  }}
                />
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  {t("providers.readyText")}
                </p>
                <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                  <p className="text-xs font-medium">{t("providers.updateKey")}</p>
                  <Input
                    type="password"
                    autoComplete="off"
                    placeholder={t("providers.newKeyPlaceholder")}
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                    className="h-9"
                  />
                  <Input
                    type="password"
                    autoComplete="new-password"
                    placeholder={t("providers.passphrase")}
                    value={passphraseSave}
                    onChange={(event) => setPassphraseSave(event.target.value)}
                    className="h-9"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="shrink-0 flex-col gap-3 border-t bg-muted/20 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {status.stored && status.unlocked ? (
              <>
                <Button type="button" variant="outline" size="sm" onClick={handleLock}>
                  {t("providers.lock")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={handleRemove}
                >
                  {t("providers.removeKey")}
                </Button>
              </>
            ) : null}
          </div>
          <div className="flex w-full justify-end gap-2 sm:w-auto">
            {isLocal ? (
              <Button
                type="button"
                disabled={localStatus?.loading}
                onClick={() => void handleSaveLocal()}
              >
                {localStatus?.loading ? t("providers.connecting") : t("providers.saveConnect")}
              </Button>
            ) : !status.stored ? (
              <Button type="button" onClick={() => void handleSave()}>
                {t("providers.saveUnlock")}
              </Button>
            ) : status.unlocked ? (
              <Button
                type="button"
                disabled={!apiKey.trim() || !passphraseSave}
                onClick={() => void handleSave()}
              >
                {t("providers.updateKey")}
              </Button>
            ) : (
              <Button type="button" onClick={() => void handleUnlock()}>
                {t("providers.unlock")}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
