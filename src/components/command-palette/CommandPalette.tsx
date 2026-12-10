import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { SHORTCUTS, shortcutKeys, type CommandsKey } from "@/lib/commands/shortcuts";
import { useUiStore } from "@/store/uiStore";
import { Check } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type AppCommand, type CommandGroup as Group } from "./useAppCommands";

const RECENT_KEY = "commandPalette.recent";
const RECENT_LIMIT = 5;
/** Search results per entity group (tables, relationships, diagrams), so large diagrams stay fast. */
const ENTITY_LIMIT = 8;

const GROUP_ORDER: readonly Group[] = [
  "Tables",
  "Relationships",
  "Diagrams",
  "Navigate",
  "Gallery",
  "Create",
  "Edit",
  "Diagram",
  "View",
  "Settings",
  "Help",
];

/** Headings are translated when shown; the group ids above stay English (code and saved state use them). */
const HEADING_KEYS = {
  Recent: "groups.recent",
  Diagrams: "groups.diagrams",
  Tables: "groups.tables",
  Relationships: "groups.relationships",
  Navigate: "groups.navigate",
  Gallery: "groups.gallery",
  Create: "groups.create",
  Edit: "groups.edit",
  Diagram: "groups.diagram",
  View: "groups.view",
  Settings: "groups.settings",
  Help: "groups.help",
} as const satisfies Record<Group | "Recent", CommandsKey>;

function readRecent(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function rememberRecent(id: string): void {
  const next = [id, ...readRecent().filter((other) => other !== id)].slice(0, RECENT_LIMIT * 2);
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
}

/** 0 for a title that starts with the query, 1 for a title that contains it, 2 for other matches, null for none. */
function score(command: AppCommand, words: readonly string[], query: string): number | null {
  const title = command.title.toLowerCase();
  const haystack = `${title} ${command.keywords ?? ""} ${command.group}`.toLowerCase();
  if (!words.every((word) => haystack.includes(word))) return null;
  if (title.startsWith(query)) return 0;
  if (title.includes(query)) return 1;
  return 2;
}

interface Section {
  heading: Group | "Recent";
  items: AppCommand[];
  /** Matches left out of an entity group. */
  more: number;
}

function buildSections(commands: readonly AppCommand[], rawQuery: string, view: "gallery" | "editor"): Section[] {
  const query = rawQuery.trim().toLowerCase();
  const byGroup = new Map<Group, { command: AppCommand; rank: number }[]>();
  const words = query.split(/\s+/).filter(Boolean);
  const sections: Section[] = [];

  if (!query) {
    const byId = new Map(commands.map((command) => [command.id, command]));
    const recent = readRecent()
      .map((id) => byId.get(id))
      .filter((command): command is AppCommand => command !== undefined && !command.entity)
      .slice(0, RECENT_LIMIT);
    if (recent.length) sections.push({ heading: "Recent", items: recent, more: 0 });
  }

  commands.forEach((command, index) => {
    // Keyboard-only aliases (Ctrl + Y for Redo) aren't listed.
    if (command.hidden) return;
    let rank: number;
    if (query) {
      const s = score(command, words, query);
      if (s === null) return;
      rank = s * 10_000 + index;
    } else {
      // Entities only show up when searching, except the diagram list on the home page.
      if (command.entity && !(view === "gallery" && command.group === "Diagrams")) return;
      rank = index;
    }
    const list = byGroup.get(command.group) ?? [];
    list.push({ command, rank });
    byGroup.set(command.group, list);
  });

  for (const group of GROUP_ORDER) {
    const list = byGroup.get(group);
    if (!list?.length) continue;
    list.sort((a, b) => a.rank - b.rank);
    const entityGroup = list[0]?.command.entity ?? false;
    const shown = entityGroup ? list.slice(0, ENTITY_LIMIT) : list;
    sections.push({ heading: group, items: shown.map((entry) => entry.command), more: list.length - shown.length });
  }
  return sections;
}

interface CommandPaletteProps {
  commands: readonly AppCommand[];
  view: "gallery" | "editor";
  /** Group names in the diagram's own words: "Collections" and "References" for MongoDB. */
  headings?: Partial<Record<Group, string>> | undefined;
}

/**
 * The command palette (Ctrl/⌘ + K): searches every command, setting, table, relationship and
 * diagram. Filtering is done here rather than by cmdk so thousands of tables stay fast.
 */
export function CommandPalette({ commands, view, headings }: CommandPaletteProps) {
  const open = useUiStore((state) => state.paletteOpen);
  const setOpen = useUiStore((state) => state.setPaletteOpen);
  const [query, setQuery] = useState("");
  const { t } = useTranslation(["commands", "common"]);

  // Start each opening with an empty search (cleared on open, so the closing fade keeps its results).
  useLayoutEffect(() => {
    if (open) setQuery("");
  }, [open]);

  // While closed, keep the last results instead of rebuilding them on every diagram change.
  const lastSections = useRef<Section[]>([]);
  const sections = useMemo(() => {
    if (open) lastSections.current = buildSections(commands, query, view);
    return lastSections.current;
  }, [open, commands, query, view]);

  const runCommand = (command: AppCommand) => {
    if (command.disabledReason) return;
    rememberRecent(command.id);
    if (command.keepOpen) {
      command.run();
      return;
    }
    setOpen(false);
    // Let the palette close first so a dialog the command opens gets focus.
    window.setTimeout(() => command.run(), 0);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent data-command-palette="" className="top-[12vh] translate-y-0 overflow-hidden p-0 sm:max-w-xl gap-0 data-[state=closed]:slide-out-to-top-[2%] data-[state=open]:slide-in-from-top-[2%]">
        <DialogTitle className="sr-only">{t("palette.title")}</DialogTitle>
        <DialogDescription className="sr-only">
          {view === "editor" ? t("palette.descriptionEditor") : t("palette.descriptionGallery")}
        </DialogDescription>
        <Command
          shouldFilter={false}
          loop
          className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]]:px-2 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-2"
        >
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={view === "editor" ? t("palette.placeholderEditor") : t("palette.placeholderGallery")}
          />
          <CommandList className="max-h-[min(60vh,460px)]" label={t("palette.results")}>
            <CommandEmpty>{t("palette.empty")}</CommandEmpty>
            {sections.map((section) => (
              <CommandGroup key={section.heading} heading={(section.heading !== "Recent" ? headings?.[section.heading] : undefined) ?? t(HEADING_KEYS[section.heading])}>
                {section.items.map((command) => {
                  const Icon = command.icon;
                  return (
                    <CommandItem
                      key={`${section.heading}:${command.id}`}
                      value={`${section.heading}:${command.id}`}
                      disabled={Boolean(command.disabledReason)}
                      onSelect={() => runCommand(command)}
                      className="gap-2"
                    >
                      {Icon ? <Icon className="!h-4 !w-4 shrink-0 text-muted-foreground" /> : null}
                      <span className="truncate">{command.title}</span>
                      {command.disabledReason ? (
                        <span className="ml-2 truncate text-xs text-muted-foreground">{command.disabledReason}</span>
                      ) : null}
                      <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
                        {command.checked ? <Check className="!h-4 !w-4 text-primary" aria-label={t("common:status.on")} /> : null}
                        {command.shortcut
                          ? shortcutKeys(SHORTCUTS[command.shortcut]).map((key) => <Kbd key={key}>{key}</Kbd>)
                          : null}
                      </span>
                    </CommandItem>
                  );
                })}
                {section.more > 0 ? (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    {t("palette.more", { count: section.more })}
                  </div>
                ) : null}
              </CommandGroup>
            ))}
          </CommandList>
          <div className="flex items-center gap-3 border-t px-3 py-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> {t("palette.hints.move")}</span>
            <span className="flex items-center gap-1"><Kbd>Enter</Kbd> {t("palette.hints.run")}</span>
            <span className="flex items-center gap-1"><Kbd>Esc</Kbd> {t("palette.hints.close")}</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
