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
  const { t } = useTranslation();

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
          <DialogTitle>Preferences</DialogTitle>
          <DialogDescription>Saved on this device and used for every diagram.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="canvas" className="flex min-h-0 w-full flex-1 flex-col">
          <TabsList className="grid h-auto w-full shrink-0 grid-cols-3 sm:h-10 sm:grid-cols-6">
            <TabsTrigger value="canvas">Canvas</TabsTrigger>
            <TabsTrigger value="relationships">Relationships</TabsTrigger>
            <TabsTrigger value="export">Export</TabsTrigger>
            <TabsTrigger value="checkpoints">Checkpoints</TabsTrigger>
            <TabsTrigger value="appearance">Appearance</TabsTrigger>
            <TabsTrigger value="advanced">Advanced</TabsTrigger>
          </TabsList>
          <div className="mt-1 min-h-0 flex-1 overflow-y-auto px-1">
            <TabsContent value="canvas" className="divide-y">
              <Row id="pref-canvas-background" label="Canvas background" description="The pattern behind the diagram.">
                <Select value={settings.canvasBackground} onValueChange={(value) => updateSettings({ canvasBackground: value as CanvasBackground })}>
                  <SelectTrigger id="pref-canvas-background" className="w-56"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="grid">Grid (fine and coarse lines)</SelectItem>
                    <SelectItem value="dots">Dots</SelectItem>
                    <SelectItem value="lines">Lines</SelectItem>
                    <SelectItem value="cross">Crosses</SelectItem>
                    <SelectItem value="none">None</SelectItem>
                  </SelectContent>
                </Select>
              </Row>
              {toggle("snapToGrid", "Snap to grid", "Tables and notes line up on the grid while you drag them.")}
              {toggle("enableFreePanning", "Free panning", "Drag the empty canvas to pan; hold Shift to select an area instead.")}
              {toggle("showMinimap", "Minimap", "An overview of the whole diagram in the corner.")}
              {toggle("rememberLastPosition", "Remember zoom and position", "Reopen each diagram where you left it.")}
              {toggle("focusTableDuringSelection", "Focus a table when selected", "Selecting a table in the sidebar moves the canvas to it.")}
              {toggle("focusRelDuringSelection", "Focus a relationship when selected", "Selecting a relationship in the sidebar moves the canvas to it.")}
              {toggle("allowTableOverlapDuringCreation", "Allow new tables to overlap", "Place new tables exactly where you click, even on top of others.")}
            </TabsContent>
            <TabsContent value="relationships" className="divide-y">
              <Row id="pref-edge-labels" label="Edge labels" description="What the middle of each relationship shows.">
                <Select value={settings.edgeLabels} onValueChange={(value) => updateSettings({ edgeLabels: value as EdgeLabelMode })}>
                  <SelectTrigger id="pref-edge-labels" className="w-56"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="off">Off (end markers)</SelectItem>
                    <SelectItem value="cardinality">Cardinality</SelectItem>
                    <SelectItem value="name">Cardinality + constraint name</SelectItem>
                    <SelectItem value="columns">Cardinality + columns</SelectItem>
                  </SelectContent>
                </Select>
              </Row>
              <Row id="pref-edge-markers" label="End markers" description="How each end shows one or many.">
                <Select value={settings.edgeMarkers} onValueChange={(value) => updateSettings({ edgeMarkers: value as EdgeMarkerStyle })}>
                  <SelectTrigger id="pref-edge-markers" className="w-56"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="chips">1 / N chips</SelectItem>
                    <SelectItem value="crowsfoot">Crow&apos;s foot</SelectItem>
                  </SelectContent>
                </Select>
              </Row>
            </TabsContent>
            <TabsContent value="export" className="divide-y">
              {toggle("exportForeignKeyConstraint", "Foreign-key constraints", "Include FOREIGN KEY constraints in SQL and DBML exports.")}
            </TabsContent>
            <TabsContent value="checkpoints" className="divide-y">
              <Row id="pref-checkpoints" label="Automatic checkpoints" description="Save a snapshot of a diagram as you work, so you can go back.">
                <Switch
                  id="pref-checkpoints"
                  checked={settings.checkpoints.enabled}
                  onCheckedChange={(checked) => updateSettings({ checkpoints: { ...settings.checkpoints, enabled: checked } })}
                />
              </Row>
              <Row
                id="pref-checkpoint-interval"
                label="How often"
                description={`Every ${settings.checkpoints.intervalMinutes} minutes, after ${settings.checkpoints.meaningfulChangeThreshold} meaningful changes; kept for ${settings.checkpoints.retentionHours} hours, at most ${settings.checkpoints.maxCountPerDiagram} per diagram.`}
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
                    Change…
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">Change from a diagram</span>
                )}
              </Row>
            </TabsContent>
            <TabsContent value="appearance" className="divide-y">
              <Row id="pref-language" label={t("language.label")} description={t("language.description")}>
                <LanguageSelect id="pref-language" className="w-56" />
              </Row>
              <Row id="pref-theme" label="Theme">
                <Select value={theme ?? "system"} onValueChange={setTheme}>
                  <SelectTrigger id="pref-theme" className="w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="light">Light</SelectItem>
                    <SelectItem value="dark">Dark</SelectItem>
                    <SelectItem value="system">System</SelectItem>
                  </SelectContent>
                </Select>
              </Row>
              <Row id="pref-sidebar-scale" label="Sidebar size" description={`${Math.round(settings.sidebarScale * 100)}%`}>
                <div className="flex w-56 items-center gap-2">
                  <Slider
                    id="pref-sidebar-scale"
                    aria-label="Sidebar size"
                    min={0.75}
                    max={1.5}
                    step={0.05}
                    value={[settings.sidebarScale]}
                    onValueChange={(value) => updateSettings({ sidebarScale: value[0] ?? 1 })}
                  />
                  <Button variant="ghost" size="sm" onClick={() => updateSettings({ sidebarScale: 1 })}>Reset</Button>
                </div>
              </Row>
            </TabsContent>
            <TabsContent value="advanced" className="divide-y">
              {toggle("showRendererStats", "Renderer stats", "Show the canvas's frame time and draw counts. For troubleshooting.")}
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
