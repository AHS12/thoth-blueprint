import { LanguageSelect } from "@/components/LanguageSelect";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { type CanvasBackground, type EdgeLabelMode, type EdgeMarkerStyle, type Settings } from "@/lib/types";
import { useStore } from "@/store/store";
import { useUiStore } from "@/store/uiStore";
import { useTheme } from "next-themes";
import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";

function Row({ id, label, description, children }: { id: string; label: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm font-medium">{label}</Label>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

type BooleanSetting = {
  [K in keyof Settings]: Settings[K] extends boolean ? K : never;
}[keyof Settings];

/**
 * Every preference in one place, grouped, reachable from Settings in both
 * views, from the command palette and with Ctrl/⌘ + ,.
 */
export function PreferencesDialog({ inEditor }: { inEditor: boolean }) {
  const open = useUiStore((state) => state.preferencesOpen);
  const setOpen = useUiStore((state) => state.setPreferencesOpen);
  const settings = useStore((state) => state.settings);
  const updateSettings = useStore((state) => state.updateSettings);
  const { theme, setTheme } = useTheme();
  const { t } = useTranslation(["settings", "common"]);

  const toggle = (key: BooleanSetting, label: string, description?: string) => (
    <Row id={`pref-${key}`} label={label} {...(description ? { description } : {})}>
      <Switch id={`pref-${key}`} checked={settings[key]} onCheckedChange={(checked) => updateSettings({ [key]: checked })} />
    </Row>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* A fixed height: switching tabs doesn't resize (and re-centre) the dialog. */}
      <DialogContent className="flex h-[min(560px,calc(100dvh-2rem))] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("preferences.title")}</DialogTitle>
          <DialogDescription>{t("preferences.description")}</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="canvas" className="flex min-h-0 w-full flex-1 flex-col">
          <TabsList className="grid h-auto w-full shrink-0 grid-cols-3 sm:h-10 sm:grid-cols-6">
            <TabsTrigger value="canvas">{t("preferences.tabs.canvas")}</TabsTrigger>
            <TabsTrigger value="relationships">{t("preferences.tabs.relationships")}</TabsTrigger>
            <TabsTrigger value="export">{t("preferences.tabs.export")}</TabsTrigger>
            <TabsTrigger value="checkpoints">{t("preferences.tabs.checkpoints")}</TabsTrigger>
            <TabsTrigger value="appearance">{t("preferences.tabs.appearance")}</TabsTrigger>
            <TabsTrigger value="advanced">{t("preferences.tabs.advanced")}</TabsTrigger>
          </TabsList>
          <div className="mt-1 min-h-0 flex-1 overflow-y-auto px-1">
            <TabsContent value="canvas" className="divide-y">
              <Row id="pref-canvas-background" label={t("preferences.canvasBackground.label")} description={t("preferences.canvasBackground.description")}>
                <Select value={settings.canvasBackground} onValueChange={(value) => updateSettings({ canvasBackground: value as CanvasBackground })}>
                  <SelectTrigger id="pref-canvas-background" className="w-56"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="grid">{t("preferences.canvasBackground.options.grid")}</SelectItem>
                    <SelectItem value="dots">{t("preferences.canvasBackground.options.dots")}</SelectItem>
                    <SelectItem value="lines">{t("preferences.canvasBackground.options.lines")}</SelectItem>
                    <SelectItem value="cross">{t("preferences.canvasBackground.options.cross")}</SelectItem>
                    <SelectItem value="none">{t("preferences.canvasBackground.options.none")}</SelectItem>
                  </SelectContent>
                </Select>
              </Row>
              {toggle("snapToGrid", t("preferences.snapToGrid.label"), t("preferences.snapToGrid.description"))}
              {toggle("enableFreePanning", t("preferences.freePanning.label"), t("preferences.freePanning.description"))}
              {toggle("showMinimap", t("preferences.minimap.label"), t("preferences.minimap.description"))}
              {toggle("rememberLastPosition", t("preferences.rememberPosition.label"), t("preferences.rememberPosition.description"))}
              {toggle("focusTableDuringSelection", t("preferences.focusTable.label"), t("preferences.focusTable.description"))}
              {toggle("focusRelDuringSelection", t("preferences.focusRelationship.label"), t("preferences.focusRelationship.description"))}
              {toggle("allowTableOverlapDuringCreation", t("preferences.tableOverlap.label"), t("preferences.tableOverlap.description"))}
            </TabsContent>
            <TabsContent value="relationships" className="divide-y">
              <Row id="pref-edge-labels" label={t("preferences.edgeLabels.label")} description={t("preferences.edgeLabels.description")}>
                <Select value={settings.edgeLabels} onValueChange={(value) => updateSettings({ edgeLabels: value as EdgeLabelMode })}>
                  <SelectTrigger id="pref-edge-labels" className="w-56"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="off">{t("preferences.edgeLabels.options.off")}</SelectItem>
                    <SelectItem value="cardinality">{t("preferences.edgeLabels.options.cardinality")}</SelectItem>
                    <SelectItem value="name">{t("preferences.edgeLabels.options.name")}</SelectItem>
                    <SelectItem value="columns">{t("preferences.edgeLabels.options.columns")}</SelectItem>
                  </SelectContent>
                </Select>
              </Row>
              <Row id="pref-edge-markers" label={t("preferences.edgeMarkers.label")} description={t("preferences.edgeMarkers.description")}>
                <Select value={settings.edgeMarkers} onValueChange={(value) => updateSettings({ edgeMarkers: value as EdgeMarkerStyle })}>
                  <SelectTrigger id="pref-edge-markers" className="w-56"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="chips">{t("preferences.edgeMarkers.options.chips")}</SelectItem>
                    <SelectItem value="crowsfoot">{t("preferences.edgeMarkers.options.crowsfoot")}</SelectItem>
                  </SelectContent>
                </Select>
              </Row>
              {toggle("routeAroundTables", t("preferences.routeAroundTables.label"), t("preferences.routeAroundTables.description"))}
              {toggle("spaceParallelLines", t("preferences.spaceParallelLines.label"), t("preferences.spaceParallelLines.description"))}
            </TabsContent>
            <TabsContent value="export" className="divide-y">
              {toggle("exportForeignKeyConstraint", t("preferences.exportForeignKeys.label"), t("preferences.exportForeignKeys.description"))}
            </TabsContent>
            <TabsContent value="checkpoints" className="divide-y">
              <Row id="pref-checkpoints" label={t("preferences.checkpoints.label")} description={t("preferences.checkpoints.description")}>
                <Switch
                  id="pref-checkpoints"
                  checked={settings.checkpoints.enabled}
                  onCheckedChange={(checked) => updateSettings({ checkpoints: { ...settings.checkpoints, enabled: checked } })}
                />
              </Row>
              <Row
                id="pref-checkpoint-interval"
                label={t("preferences.checkpointInterval.label")}
                description={t("preferences.checkpointInterval.description", {
                  minutes: settings.checkpoints.intervalMinutes,
                  changes: settings.checkpoints.meaningfulChangeThreshold,
                  hours: settings.checkpoints.retentionHours,
                  max: settings.checkpoints.maxCountPerDiagram,
                })}
              >
                {inEditor ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setOpen(false);
                      useUiStore.getState().sendRequest("editor.checkpointSettings");
                    }}
                  >
                    {t("preferences.checkpointInterval.change")}
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">{t("preferences.checkpointInterval.changeFromDiagram")}</span>
                )}
              </Row>
            </TabsContent>
            <TabsContent value="appearance" className="divide-y">
              <Row id="pref-language" label={t("common:language.label")} description={t("common:language.description")}>
                <LanguageSelect id="pref-language" className="w-56" />
              </Row>
              <Row id="pref-theme" label={t("preferences.theme.label")}>
                <Select value={theme ?? "system"} onValueChange={setTheme}>
                  <SelectTrigger id="pref-theme" className="w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="light">{t("theme.light")}</SelectItem>
                    <SelectItem value="dark">{t("theme.dark")}</SelectItem>
                    <SelectItem value="system">{t("theme.system")}</SelectItem>
                  </SelectContent>
                </Select>
              </Row>
              <Row id="pref-sidebar-scale" label={t("preferences.sidebarScale.label")} description={t("preferences.sidebarScale.value", { percent: Math.round(settings.sidebarScale * 100) })}>
                <div className="flex w-56 items-center gap-2">
                  <Slider
                    id="pref-sidebar-scale"
                    aria-label={t("preferences.sidebarScale.label")}
                    min={0.75}
                    max={1.5}
                    step={0.05}
                    value={[settings.sidebarScale]}
                    onValueChange={(value) => updateSettings({ sidebarScale: value[0] ?? 1 })}
                  />
                  <Button variant="ghost" size="sm" onClick={() => updateSettings({ sidebarScale: 1 })}>{t("common:actions.reset")}</Button>
                </div>
              </Row>
            </TabsContent>
            <TabsContent value="advanced" className="divide-y">
              {toggle("showRendererStats", t("preferences.rendererStats.label"), t("preferences.rendererStats.description"))}
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
