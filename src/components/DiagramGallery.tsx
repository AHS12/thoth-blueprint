import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LanguageRadioItems } from "@/components/LanguageSelect";
import { Input } from "@/components/ui/input";
import { TableBody, TableCell, TableHead, TableHeader, TableRow, Table as UiTable } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePWA } from "@/hooks/usePWA";
import { exportDbToJson } from "@/lib/backup";
import { colors } from "@/lib/constants";
import { diagramTypeLabel } from "@/lib/db-types";
import { getDialect } from "@/lib/dialects";
import { diagramEdges } from "@/lib/document/references";
import { type DatabaseType, type DiagramPlatform, type Diagram } from "@/lib/types";
import { useStore, type StoreState } from "@/store/store";
import { useFormat } from "@/i18n/hooks";
import { useTranslation } from "react-i18next";
import { Copy, GitCommitHorizontal, Grid, Import, List, Pencil, Languages, PlusCircle, RotateCcw, Save, Settings, Sparkles, Table, Trash2, Upload } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { cn } from "@/lib/utils";
import { IconButton } from "./IconButton";
import { useUiRequest, useUiStore } from "@/store/uiStore";
import { AppIntro } from "./AppIntro";
import { CommandPaletteButton } from "./command-palette/CommandPaletteButton";
import { CreateDiagramDialog } from "./CreateDiagramDialog";
import { ImportDialog } from "./ImportDialog";
import { LoadProjectDialog } from "./LoadProjectDialog";
import { RenameDiagramDialog } from "./RenameDiagramDialog";
import { DatabaseTypeIcon } from "./icons/DatabaseTypeIcon";
import { WelcomePanel } from "./onboarding/WelcomePanel";
import { AnnouncementBanner } from "./announcements/AnnouncementBanner";

/** Tables or collections in a diagram, not counting soft-deleted ones. */
const liveNodeCount = (diagram: Diagram) => diagram.data.nodes?.filter(n => !n.data.isDeleted).length || 0;

interface DiagramGalleryProps {
  onInstallAppRequest: () => void;
  onCheckForUpdate: () => void;
  onViewAbout: () => void;
  onViewWhatsNew: () => void;
  onViewHelpCenter: () => void;
  onStartTour: () => void;
}

export default function DiagramGallery({ onInstallAppRequest, onCheckForUpdate, onViewAbout, onViewWhatsNew, onViewHelpCenter, onStartTour }: DiagramGalleryProps) {
  const { formatRelativeTime } = useFormat();
  const { t } = useTranslation(["gallery", "common"]);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isRenameDialogOpen, setIsRenameDialogOpen] = useState(false);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const [isLoadProjectDialogOpen, setIsLoadProjectDialogOpen] = useState(false);
  const [diagramToEdit, setDiagramToEdit] = useState<Diagram | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortType, setSortType] = useState<"name" | "modified">("modified");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [currentPage, setCurrentPage] = useState(1);
  const [tab, setTab] = useState<"diagrams" | "trash">("diagrams");
  // The grid shows eight cards a page: two full rows at four columns, so the page buttons stay in view.
  const pageSize = viewMode === "grid" ? 8 : 10;

  // Commands from the palette (Ctrl/⌘ + K).
  useUiRequest(
    [
      "gallery.createDiagram", "gallery.importDiagram", "gallery.loadSave", "gallery.showDiagrams",
      "gallery.showTrash", "gallery.gridView", "gallery.listView", "gallery.sortByName", "gallery.sortByModified",
    ],
    (request) => {
      switch (request) {
        case "gallery.createDiagram": setIsCreateDialogOpen(true); break;
        case "gallery.importDiagram": setIsImportDialogOpen(true); break;
        case "gallery.loadSave": setIsLoadProjectDialogOpen(true); break;
        case "gallery.showDiagrams": setTab("diagrams"); break;
        case "gallery.showTrash": setTab("trash"); break;
        case "gallery.gridView": setTab("diagrams"); setViewMode("grid"); break;
        case "gallery.listView": setTab("diagrams"); setViewMode("list"); break;
        case "gallery.sortByName": setTab("diagrams"); setSortType("name"); setSortOrder("asc"); break;
        case "gallery.sortByModified": setTab("diagrams"); setSortType("modified"); setSortOrder("desc"); break;
        default: break;
      }
    },
  );
  const isMobile = useIsMobile();

  // Force grid view when on mobile
  useEffect(() => {
    if (isMobile) {
      setViewMode("grid");
    }
  }, [isMobile]);

  const {
    setSelectedDiagramId,
    createDiagram,
    renameDiagram,
    duplicateDiagram,
    moveDiagramToTrash,
    restoreDiagram,
    permanentlyDeleteDiagram,
  } = useStore(
    useShallow((state: StoreState) => ({
      setSelectedDiagramId: state.setSelectedDiagramId,
      createDiagram: state.createDiagram,
      renameDiagram: state.renameDiagram,
      duplicateDiagram: state.duplicateDiagram,
      moveDiagramToTrash: state.moveDiagramToTrash,
      restoreDiagram: state.restoreDiagram,
      permanentlyDeleteDiagram: state.permanentlyDeleteDiagram,
    }))
  );

  const diagrams = useStore((state) => state.diagrams);

  const { theme, setTheme } = useTheme();
  const { isInstalled } = usePWA();

  const activeDiagrams = diagrams?.filter(d => !d.deletedAt);
  const trashedDiagrams = diagrams?.filter(d => d.deletedAt);
  const hasDiagrams = (activeDiagrams?.length ?? 0) > 0;
  // With nothing saved and nothing in the trash, the welcome panel is the whole page.
  const showLibrary = hasDiagrams || (trashedDiagrams?.length ?? 0) > 0;

  // Filter and sort active diagrams
  const filteredAndSortedDiagrams = useMemo(() => {
    if (!activeDiagrams) return [];

    const filtered = activeDiagrams.filter(diagram =>
      diagram.name.toLowerCase().includes(searchTerm.toLowerCase())
    );

    return filtered.sort((a, b) => {
      if (sortType === "name") {
        const nameA = a.name.toLowerCase();
        const nameB = b.name.toLowerCase();

        if (sortOrder === "asc") {
          return nameA.localeCompare(nameB);
        } else {
          return nameB.localeCompare(nameA);
        }
      } else {
        // Sort by last modified (updatedAt)
        const dateA = new Date(a.updatedAt).getTime();
        const dateB = new Date(b.updatedAt).getTime();

        if (sortOrder === "asc") {
          return dateA - dateB; // Oldest first
        } else {
          return dateB - dateA; // Newest first
        }
      }
    });
  }, [activeDiagrams, searchTerm, sortType, sortOrder]);

  const totalPages = useMemo(() => {
    return Math.max(1, Math.ceil(filteredAndSortedDiagrams.length / pageSize));
  }, [filteredAndSortedDiagrams, pageSize]);

  const paginatedDiagrams = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return filteredAndSortedDiagrams.slice(startIndex, startIndex + pageSize);
  }, [filteredAndSortedDiagrams, currentPage, pageSize]);

  useEffect(() => {
    // Reset to first page when search or sort changes
    setCurrentPage(1);
  }, [searchTerm, sortType, sortOrder]);

  useEffect(() => {
    // Clamp current page when totalPages shrinks
    setCurrentPage((prev) => Math.min(prev, totalPages));
  }, [totalPages]);
  const activeDiagramNames = activeDiagrams.map(d => d.name);

  const handleCreateDiagram = async ({ name, dbType, platform }: { name: string; dbType: DatabaseType; platform?: DiagramPlatform | undefined }) => {
    await createDiagram({
      name,
      dbType,
      data: { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 }, isLocked: false, ...(platform ? { platform } : {}) },
    });
  };

  const openRenameDialog = (diagram: Diagram) => {
    setDiagramToEdit(diagram);
    setIsRenameDialogOpen(true);
  };

  // dbTypeDisplay moved to shared icon component

  return (
    <div className="h-full w-full overflow-y-auto bg-background p-3 md:p-6 xl:p-8">
      <div className="mx-auto flex max-w-7xl flex-col">
        <div className="mb-3 empty:hidden md:mb-4">
          <AnnouncementBanner placement="gallery" />
        </div>

        {/* Someone with no diagrams gets the welcome panel; after that, their diagrams come first. */}
        {hasDiagrams ? (
          <div data-tour="gallery-intro" className="mb-3 md:mb-4">
            <AppIntro />
          </div>
        ) : (
          <div className="mb-4 md:mb-5">
            <WelcomePanel
              onCreate={() => setIsCreateDialogOpen(true)}
              onImport={() => setIsImportDialogOpen(true)}
              onStartTour={onStartTour}
            />
          </div>
        )}

        <div className={cn(
          "flex flex-col items-start justify-between gap-3 md:flex-row md:items-center",
          // Without a library, only the palette and settings remain: a small bar above the welcome panel.
          showLibrary ? "mb-5 mt-4 md:mt-5" : "order-first mb-3 self-end md:flex-row",
        )}>
          {showLibrary && <h1 className="text-2xl md:text-3xl font-bold tracking-tight md:shrink-0 md:whitespace-nowrap">{t("header.title")}</h1>}
          <div className="flex min-w-0 flex-wrap items-center gap-2 self-start md:self-center md:justify-end">
            <CommandPaletteButton />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton label={t("settingsMenu.label")} variant="outline" data-tour="gallery-settings">
                  <Settings className="h-4 w-4" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => useUiStore.getState().setPreferencesOpen(true)}>{t("settingsMenu.preferences")}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => useUiStore.getState().setExamplesOpen(true)}>{t("settingsMenu.openExample")}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportDbToJson()}>{t("settingsMenu.backUp")}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setIsLoadProjectDialogOpen(true)}>{t("settingsMenu.restore")}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>{t("settingsMenu.theme")}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
                      <DropdownMenuRadioItem value="light">{t("settingsMenu.themeLight")}</DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="dark">{t("settingsMenu.themeDark")}</DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="system">{t("settingsMenu.themeSystem")}</DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Languages className="me-2 h-4 w-4" />
                    {t("common:language.label")}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <LanguageRadioItems Group={DropdownMenuRadioGroup} Item={DropdownMenuRadioItem} />
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onCheckForUpdate}>{t("settingsMenu.checkForUpdates")}</DropdownMenuItem>
                {!isInstalled && (
                  <DropdownMenuItem onClick={onInstallAppRequest}>{t("settingsMenu.installApp")}</DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onViewHelpCenter}>{t("settingsMenu.helpCenter")}</DropdownMenuItem>
                <DropdownMenuItem onClick={onViewAbout}>{t("settingsMenu.about")}</DropdownMenuItem>
                <DropdownMenuItem onClick={onViewWhatsNew}>{t("settingsMenu.whatsNew")}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => useUiStore.getState().setAnnouncementsOpen(true)}>{t("settingsMenu.announcements")}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {hasDiagrams && (<>
            <Button variant="outline" onClick={() => useUiStore.getState().setExamplesOpen(true)} data-tour="gallery-examples" aria-label={t("header.examples.label")} title={t("header.examples.title")}>
              <Sparkles className="h-4 w-4 md:me-2" />
              <span className="hidden md:inline">{t("header.examples.text")}</span>
            </Button>
            <Button variant="outline" onClick={() => setIsLoadProjectDialogOpen(true)} aria-label={t("header.restore.label")} title={t("header.restore.title")}>
              <Upload className="h-4 w-4 md:me-2" />
              <span className="hidden md:inline">{t("header.restore.label")}</span>
            </Button>
            <Button variant="outline" onClick={exportDbToJson} aria-label={t("header.backUp.label")} title={t("header.backUp.title")}>
              <Save className="h-4 w-4 md:me-2" />
              <span className="hidden md:inline">{t("header.backUp.label")}</span>
            </Button>
            <Button variant="outline" onClick={() => setIsImportDialogOpen(true)} data-tour="gallery-import" aria-label={t("header.import")}>
              <Import className="h-4 w-4 md:me-2" />
              <span className="hidden md:inline">{t("header.import")}</span>
            </Button>
            <Button onClick={() => setIsCreateDialogOpen(true)} data-tour="gallery-create" aria-label={t("header.create.label")}>
              <PlusCircle className="h-4 w-4 md:me-2" />
              <span className="hidden md:inline">{t("header.create.text")}</span>
            </Button>
            </>)}
          </div>
        </div>

        {showLibrary && (
        <Tabs value={tab} onValueChange={(value) => setTab(value === "trash" ? "trash" : "diagrams")} className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="diagrams">{t("tabs.diagrams")}</TabsTrigger>
            <TabsTrigger value="trash">{trashedDiagrams && trashedDiagrams.length > 0 ? t("tabs.trashCount", { count: trashedDiagrams.length }) : t("tabs.trash")}</TabsTrigger>
          </TabsList>
          <TabsContent value="diagrams" className="mt-6">
            <div className="flex flex-col sm:flex-row gap-4 mb-6">
              <div className="flex-1">
                <Input
                  placeholder={t("search.placeholder")}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="max-w-sm"
                />
              </div>
              <div className="flex gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline">
                      {sortType === "name"
                        ? (sortOrder === "asc" ? t("sort.buttonNameAsc") : t("sort.buttonNameDesc"))
                        : (sortOrder === "desc" ? t("sort.buttonNewest") : t("sort.buttonOldest"))}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem onClick={() => { setSortType("name"); setSortOrder("asc"); }}>
                      {t("sort.nameAsc")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => { setSortType("name"); setSortOrder("desc"); }}>
                      {t("sort.nameDesc")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => { setSortType("modified"); setSortOrder("desc"); }}>
                      {t("sort.newest")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => { setSortType("modified"); setSortOrder("asc"); }}>
                      {t("sort.oldest")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <div className="hidden sm:flex gap-2">
                  <ToggleGroup type="single" value={viewMode} onValueChange={(value) => value && setViewMode(value as "grid" | "list")}>
                    <ToggleGroupItem value="grid" aria-label={t("view.grid")}>
                      <Grid className="h-4 w-4" />
                    </ToggleGroupItem>
                    <ToggleGroupItem value="list" aria-label={t("view.list")}>
                      <List className="h-4 w-4" />
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
              </div>
            </div>
            {filteredAndSortedDiagrams.length > 0 ? (
              viewMode === "grid" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                  {paginatedDiagrams.map((diagram) => (
                    <div key={diagram.id} className="relative group">
                      <Card
                        className="hover:shadow-lg hover:border-primary transition-all cursor-pointer flex flex-col h-full overflow-hidden"
                        onClick={() => setSelectedDiagramId(diagram.id!)}
                      >
                        <div style={{ backgroundColor: diagram.data.nodes?.[0]?.data.color || colors.DEFAULT_DIAGRAM_COLOR }} className="h-2 w-full" />
                        <CardHeader>
                          {/* On phones the duplicate / rename / delete buttons are always shown over the top right,
                              so the title keeps clear of them; on larger screens they only appear on hover. */}
                          <CardTitle className="pe-24 leading-snug sm:pe-0" title={diagram.name}>
                            {/* The padding clears the card buttons on the page's end side; only the name follows its own direction. */}
                            <span className="block truncate" dir="auto">{diagram.name}</span>
                          </CardTitle>
                          <CardDescription className="flex items-center gap-2 pt-1">
                            <DatabaseTypeIcon dbType={diagram.dbType} platform={diagram.data.platform} className="h-4 w-auto" />
                            {diagramTypeLabel(diagram)}
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="flex-grow space-y-3 text-sm text-muted-foreground">
                          <div className="flex items-center gap-2">
                            <Table className="h-4 w-4" />
                            <span>{getDialect(diagram.dbType).entityNoun === "collection"
                              ? t("card.collections", { count: liveNodeCount(diagram) })
                              : t("card.tables", { count: liveNodeCount(diagram) })}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <GitCommitHorizontal className="h-4 w-4" />
                            <span>{getDialect(diagram.dbType).fieldReferences
                              ? t("card.references", { count: diagramEdges(diagram).length })
                              : t("card.relationships", { count: diagramEdges(diagram).length })}</span>
                          </div>
                        </CardContent>
                        <CardFooter>
                          <p className="text-xs text-muted-foreground">
                            {t("card.updated", { time: formatRelativeTime(new Date(diagram.updatedAt)) })}
                          </p>
                        </CardFooter>
                      </Card>
                      <div className="absolute top-4 end-2 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                        <IconButton label={t("common:actions.duplicate")} variant="outline" className="h-8 w-8" onClick={(e) => {
                          e.stopPropagation();
                          duplicateDiagram(diagram.id!);
                        }}>
                          <Copy className="h-4 w-4" />
                        </IconButton>
                        <IconButton label={t("common:actions.rename")} variant="outline" className="h-8 w-8" onClick={() => openRenameDialog(diagram)}>
                          <Pencil className="h-4 w-4" />
                        </IconButton>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <IconButton label={t("moveToTrash.label")} variant="destructive" className="h-8 w-8">
                              <Trash2 className="h-4 w-4" />
                            </IconButton>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{t("moveToTrash.title")}</AlertDialogTitle>
                              <AlertDialogDescription>
                                {t("moveToTrash.description", { name: diagram.name })}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{t("common:actions.cancel")}</AlertDialogCancel>
                              <AlertDialogAction onClick={() => moveDiagramToTrash(diagram.id!)}>{t("moveToTrash.confirm")}</AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Card>
                  <UiTable>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("list.name")}</TableHead>
                        <TableHead>{t("list.databaseType")}</TableHead>
                        <TableHead>{t("list.entities")}</TableHead>
                        <TableHead>{t("list.edges")}</TableHead>
                        <TableHead>{t("list.lastUpdated")}</TableHead>
                        <TableHead className="text-end">{t("list.actions")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paginatedDiagrams.map((diagram) => (
                        <TableRow key={diagram.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setSelectedDiagramId(diagram.id!)}>
                          <TableCell className="font-medium">
                            <div className="flex items-center gap-2">
                              <div
                                className="w-3 h-3 rounded-full"
                                style={{ backgroundColor: diagram.data.nodes?.[0]?.data.color || colors.DEFAULT_DIAGRAM_COLOR }}
                              />
                              <span dir="auto">{diagram.name}</span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <DatabaseTypeIcon dbType={diagram.dbType} platform={diagram.data.platform} className="h-4 w-auto" />
                              {diagramTypeLabel(diagram)}
                            </div>
                          </TableCell>
                          <TableCell>
                            {getDialect(diagram.dbType).entityNoun === "collection"
                              ? t("list.collections", { count: liveNodeCount(diagram) })
                              : t("list.tables", { count: liveNodeCount(diagram) })}
                          </TableCell>
                          <TableCell>
                            {getDialect(diagram.dbType).fieldReferences
                              ? t("list.references", { count: diagramEdges(diagram).length })
                              : t("list.relationships", { count: diagramEdges(diagram).length })}
                          </TableCell>
                          <TableCell>{formatRelativeTime(new Date(diagram.updatedAt))}</TableCell>
                          <TableCell className="text-end space-x-2 rtl:space-x-reverse" onClick={(e) => e.stopPropagation()}>
                            <IconButton label={t("common:actions.duplicate")} variant="ghost" className="h-8 w-8" onClick={(e) => {
                              e.stopPropagation();
                              duplicateDiagram(diagram.id!);
                            }}>
                              <Copy className="h-4 w-4" />
                            </IconButton>
                            <IconButton label={t("common:actions.rename")} variant="ghost" className="h-8 w-8" onClick={() => openRenameDialog(diagram)}>
                              <Pencil className="h-4 w-4" />
                            </IconButton>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <IconButton label={t("moveToTrash.label")} variant="destructive" className="h-8 w-8">
                                  <Trash2 className="h-4 w-4" />
                                </IconButton>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>{t("moveToTrash.title")}</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    {t("moveToTrash.description", { name: diagram.name })}
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>{t("common:actions.cancel")}</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => moveDiagramToTrash(diagram.id!)}>{t("moveToTrash.confirm")}</AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </UiTable>
                </Card>
              )
            ) : (
              <div className="text-center py-24 border-2 border-dashed rounded-lg">
                <h2 className="text-xl font-semibold">
                  {searchTerm ? t("empty.noResultsTitle") : t("empty.noDiagramsTitle")}
                </h2>
                <p className="text-muted-foreground mt-2 mb-4">
                  {searchTerm ? t("empty.noResultsBody") : t("empty.noDiagramsBody")}
                </p>
                {!searchTerm && (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button onClick={() => setIsCreateDialogOpen(true)}>
                      <PlusCircle className="h-4 w-4 me-2" /> {t("empty.create")}
                    </Button>
                    <Button variant="outline" onClick={() => setIsImportDialogOpen(true)}>
                      <Import className="h-4 w-4 me-2" /> {t("header.import")}
                    </Button>
                  </div>
                )}
              </div>
            )
            }

            {filteredAndSortedDiagrams.length > 0 && totalPages > 1 && (
              <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
                <Button
                  variant="outline"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="w-full sm:w-auto"
                  aria-label={t("pagination.previousLabel")}
                >
                  {t("common:actions.previous")}
                </Button>
                <span className="text-sm text-muted-foreground" aria-live="polite">
                  {t("pagination.page", { current: currentPage, total: totalPages })}
                </span>
                <Button
                  variant="outline"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="w-full sm:w-auto"
                  aria-label={t("pagination.nextLabel")}
                >
                  {t("common:actions.next")}
                </Button>
              </div>
            )}
          </TabsContent>
          <TabsContent value="trash" className="mt-6">
            {trashedDiagrams && trashedDiagrams.length > 0 ? (
              <>
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">
                  {t("trash.count", { count: trashedDiagrams.length })}
                </p>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" size="sm" className="text-destructive">
                      <Trash2 className="h-4 w-4 me-2" /> {t("trash.empty")}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("trash.emptyConfirm.title")}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("trash.emptyConfirm.description", { count: trashedDiagrams.length })}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("common:actions.cancel")}</AlertDialogCancel>
                      <AlertDialogAction
                        className={buttonVariants({ variant: "destructive" })}
                        onClick={() => trashedDiagrams.forEach((d) => d.id !== undefined && permanentlyDeleteDiagram(d.id))}
                      >
                        {t("trash.emptyConfirm.confirm", { count: trashedDiagrams.length })}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
              <Card>
                <UiTable>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("list.name")}</TableHead>
                      <TableHead>{t("trash.deletedAt")}</TableHead>
                      <TableHead className="text-end">{t("list.actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {trashedDiagrams.map((diagram) => (
                      <TableRow key={diagram.id}>
                        <TableCell className="font-medium"><span dir="auto">{diagram.name}</span></TableCell>
                        <TableCell>{formatRelativeTime(new Date(diagram.deletedAt!))}</TableCell>
                        <TableCell className="text-end space-x-2 rtl:space-x-reverse">
                          <Button variant="ghost" size="sm" onClick={() => restoreDiagram(diagram.id!)}>
                            <RotateCcw className="h-4 w-4 me-2" /> {t("common:actions.restore")}
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button variant="destructive" size="sm">
                                <Trash2 className="h-4 w-4 me-2" /> {t("trash.deletePermanently")}
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>{t("trash.deleteConfirm.title")}</AlertDialogTitle>
                                <AlertDialogDescription>
                                  {t("trash.deleteConfirm.description", { name: diagram.name })}
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>{t("common:actions.cancel")}</AlertDialogCancel>
                                <AlertDialogAction
                                  className={buttonVariants({ variant: "destructive" })}
                                  onClick={() => permanentlyDeleteDiagram(diagram.id!)}
                                >
                                  {t("trash.deletePermanently")}
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </UiTable>
              </Card>
              </>
            ) : (
              <div className="text-center py-24 border-2 border-dashed rounded-lg">
                <h2 className="text-xl font-semibold">{t("trash.emptyStateTitle")}</h2>
                <p className="text-muted-foreground mt-2">{t("trash.emptyStateBody")}</p>
              </div>
            )}
          </TabsContent>
        </Tabs>
        )}
      </div>

      <CreateDiagramDialog
        isOpen={isCreateDialogOpen}
        onOpenChange={setIsCreateDialogOpen}
        onCreateDiagram={handleCreateDiagram}
        existingDiagramNames={activeDiagramNames}
      />
      <ImportDialog
        isOpen={isImportDialogOpen}
        onOpenChange={setIsImportDialogOpen}
      />
      <RenameDiagramDialog
        isOpen={isRenameDialogOpen}
        onOpenChange={setIsRenameDialogOpen}
        onRenameDiagram={renameDiagram}
        diagram={diagramToEdit}
        existingDiagramNames={activeDiagramNames}
      />
      <LoadProjectDialog
        isOpen={isLoadProjectDialogOpen}
        onOpenChange={setIsLoadProjectDialogOpen}
      />
    </div>
  );
}