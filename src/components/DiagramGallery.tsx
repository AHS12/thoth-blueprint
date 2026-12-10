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
import { Input } from "@/components/ui/input";
import { TableBody, TableCell, TableHead, TableHeader, TableRow, Table as UiTable } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePWA } from "@/hooks/usePWA";
import { exportDbToJson } from "@/lib/backup";
import { colors } from "@/lib/constants";
import { diagramTypeLabel } from "@/lib/db-types";
import { entityLabel, getDialect } from "@/lib/dialects";
import { diagramEdges } from "@/lib/document/references";
import { type DatabaseType, type DiagramPlatform, type Diagram } from "@/lib/types";
import { useStore, type StoreState } from "@/store/store";
import { formatDistanceToNow } from "date-fns";
import { Copy, GitCommitHorizontal, Grid, Import, List, Pencil, PlusCircle, RotateCcw, Save, Settings, Sparkles, Table, Trash2, Upload } from "lucide-react";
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

interface DiagramGalleryProps {
  onInstallAppRequest: () => void;
  onCheckForUpdate: () => void;
  onViewAbout: () => void;
  onViewWhatsNew: () => void;
  onViewHelpCenter: () => void;
  onStartTour: () => void;
}

export default function DiagramGallery({ onInstallAppRequest, onCheckForUpdate, onViewAbout, onViewWhatsNew, onViewHelpCenter, onStartTour }: DiagramGalleryProps) {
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
  const PAGE_SIZE = 10;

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
    importDiagram,
    renameDiagram,
    duplicateDiagram,
    moveDiagramToTrash,
    restoreDiagram,
    permanentlyDeleteDiagram,
  } = useStore(
    useShallow((state: StoreState) => ({
      setSelectedDiagramId: state.setSelectedDiagramId,
      createDiagram: state.createDiagram,
      importDiagram: state.importDiagram,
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
    return Math.max(1, Math.ceil(filteredAndSortedDiagrams.length / PAGE_SIZE));
  }, [filteredAndSortedDiagrams]);

  const paginatedDiagrams = useMemo(() => {
    const startIndex = (currentPage - 1) * PAGE_SIZE;
    return filteredAndSortedDiagrams.slice(startIndex, startIndex + PAGE_SIZE);
  }, [filteredAndSortedDiagrams, currentPage]);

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

  const handleImportDiagram = async (diagramData: { name: string; dbType: DatabaseType; data: Diagram['data'] }) => {
    await importDiagram({
      ...diagramData,
      data: { ...diagramData.data, isLocked: diagramData.data.isLocked ?? false }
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
          {showLibrary && <h1 className="text-2xl md:text-3xl font-bold tracking-tight">My Diagrams</h1>}
          <div className="flex flex-wrap items-center gap-2 self-start md:self-center lg:flex-nowrap">
            <CommandPaletteButton />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton label="Settings" variant="outline" data-tour="gallery-settings">
                  <Settings className="h-4 w-4" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => useUiStore.getState().setPreferencesOpen(true)}>Preferences…</DropdownMenuItem>
                <DropdownMenuItem onClick={() => useUiStore.getState().setExamplesOpen(true)}>Open an example…</DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportDbToJson()}>Back up all data</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setIsLoadProjectDialogOpen(true)}>Restore backup…</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>Theme</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
                      <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onCheckForUpdate}>Check for updates</DropdownMenuItem>
                {!isInstalled && (
                  <DropdownMenuItem onClick={onInstallAppRequest}>Install app</DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onViewHelpCenter}>Help center</DropdownMenuItem>
                <DropdownMenuItem onClick={onViewAbout}>About</DropdownMenuItem>
                <DropdownMenuItem onClick={onViewWhatsNew}>What's New</DropdownMenuItem>
                <DropdownMenuItem onClick={() => useUiStore.getState().setAnnouncementsOpen(true)}>Announcements</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {hasDiagrams && (<>
            <Button variant="outline" onClick={() => useUiStore.getState().setExamplesOpen(true)} data-tour="gallery-examples" aria-label="Open an example" title="Open a ready-made example diagram">
              <Sparkles className="h-4 w-4 md:mr-2" />
              <span className="hidden md:inline">Examples</span>
            </Button>
            <Button variant="outline" onClick={() => setIsLoadProjectDialogOpen(true)} aria-label="Restore backup" title="Restore all diagrams from a backup file">
              <Upload className="h-4 w-4 md:mr-2" />
              <span className="hidden md:inline">Restore backup</span>
            </Button>
            <Button variant="outline" onClick={exportDbToJson} aria-label="Back up all data" title="Download a backup of every diagram">
              <Save className="h-4 w-4 md:mr-2" />
              <span className="hidden md:inline">Back up all data</span>
            </Button>
            <Button variant="outline" onClick={() => setIsImportDialogOpen(true)} data-tour="gallery-import" aria-label="Import diagram">
              <Import className="h-4 w-4 md:mr-2" />
              <span className="hidden md:inline">Import diagram</span>
            </Button>
            <Button onClick={() => setIsCreateDialogOpen(true)} data-tour="gallery-create" aria-label="Create new diagram">
              <PlusCircle className="h-4 w-4 md:mr-2" />
              <span className="hidden md:inline">Create new</span>
            </Button>
            </>)}
          </div>
        </div>

        {showLibrary && (
        <Tabs value={tab} onValueChange={(value) => setTab(value === "trash" ? "trash" : "diagrams")} className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="diagrams">Diagrams</TabsTrigger>
            <TabsTrigger value="trash">Trash{trashedDiagrams && trashedDiagrams.length > 0 ? ` (${trashedDiagrams.length})` : ""}</TabsTrigger>
          </TabsList>
          <TabsContent value="diagrams" className="mt-6">
            <div className="flex flex-col sm:flex-row gap-4 mb-6">
              <div className="flex-1">
                <Input
                  placeholder="Search diagrams..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="max-w-sm"
                />
              </div>
              <div className="flex gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline">
                      Sort: {sortType === "name"
                        ? (sortOrder === "asc" ? "A-Z" : "Z-A")
                        : (sortOrder === "desc" ? "Newest" : "Oldest")}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem onClick={() => { setSortType("name"); setSortOrder("asc"); }}>
                      Name (A-Z)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => { setSortType("name"); setSortOrder("desc"); }}>
                      Name (Z-A)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => { setSortType("modified"); setSortOrder("desc"); }}>
                      Last Modified (Newest First)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => { setSortType("modified"); setSortOrder("asc"); }}>
                      Last Modified (Oldest First)
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <div className="hidden sm:flex gap-2">
                  <ToggleGroup type="single" value={viewMode} onValueChange={(value) => value && setViewMode(value as "grid" | "list")}>
                    <ToggleGroupItem value="grid" aria-label="Grid view">
                      <Grid className="h-4 w-4" />
                    </ToggleGroupItem>
                    <ToggleGroupItem value="list" aria-label="List view">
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
                          <CardTitle className="truncate pr-24 leading-snug sm:pr-0" title={diagram.name}>{diagram.name}</CardTitle>
                          <CardDescription className="flex items-center gap-2 pt-1">
                            <DatabaseTypeIcon dbType={diagram.dbType} platform={diagram.data.platform} className="h-4 w-auto" />
                            {diagramTypeLabel(diagram)}
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="flex-grow space-y-3 text-sm text-muted-foreground">
                          <div className="flex items-center gap-2">
                            <Table className="h-4 w-4" />
                            <span>{diagram.data.nodes?.filter(n => !n.data.isDeleted).length || 0} {entityLabel(diagram.dbType, true)}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <GitCommitHorizontal className="h-4 w-4" />
                            <span>{diagramEdges(diagram).length} {getDialect(diagram.dbType).fieldReferences ? "References" : "Relationships"}</span>
                          </div>
                        </CardContent>
                        <CardFooter>
                          <p className="text-xs text-muted-foreground">
                            Updated {formatDistanceToNow(new Date(diagram.updatedAt), { addSuffix: true })}
                          </p>
                        </CardFooter>
                      </Card>
                      <div className="absolute top-4 right-2 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                        <IconButton label="Duplicate" variant="outline" className="h-8 w-8" onClick={(e) => {
                          e.stopPropagation();
                          duplicateDiagram(diagram.id!);
                        }}>
                          <Copy className="h-4 w-4" />
                        </IconButton>
                        <IconButton label="Rename" variant="outline" className="h-8 w-8" onClick={() => openRenameDialog(diagram)}>
                          <Pencil className="h-4 w-4" />
                        </IconButton>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <IconButton label="Move to trash" variant="destructive" className="h-8 w-8">
                              <Trash2 className="h-4 w-4" />
                            </IconButton>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Move to Trash?</AlertDialogTitle>
                              <AlertDialogDescription>
                                This will move the "{diagram.name}" diagram to the trash. You can restore it later.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction onClick={() => moveDiagramToTrash(diagram.id!)}>Move to Trash</AlertDialogAction>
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
                        <TableHead>Name</TableHead>
                        <TableHead>Database Type</TableHead>
                        <TableHead>Tables / collections</TableHead>
                        <TableHead>Relationships / references</TableHead>
                        <TableHead>Last Updated</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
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
                              {diagram.name}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <DatabaseTypeIcon dbType={diagram.dbType} platform={diagram.data.platform} className="h-4 w-auto" />
                              {diagramTypeLabel(diagram)}
                            </div>
                          </TableCell>
                          <TableCell>
                            {diagram.data.nodes?.filter(n => !n.data.isDeleted).length || 0} {getDialect(diagram.dbType).entityNoun}s
                          </TableCell>
                          <TableCell>
                            {diagramEdges(diagram).length} {getDialect(diagram.dbType).fieldReferences ? "references" : "relationships"}
                          </TableCell>
                          <TableCell>{formatDistanceToNow(new Date(diagram.updatedAt), { addSuffix: true })}</TableCell>
                          <TableCell className="text-right space-x-2" onClick={(e) => e.stopPropagation()}>
                            <IconButton label="Duplicate" variant="ghost" className="h-8 w-8" onClick={(e) => {
                              e.stopPropagation();
                              duplicateDiagram(diagram.id!);
                            }}>
                              <Copy className="h-4 w-4" />
                            </IconButton>
                            <IconButton label="Rename" variant="ghost" className="h-8 w-8" onClick={() => openRenameDialog(diagram)}>
                              <Pencil className="h-4 w-4" />
                            </IconButton>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <IconButton label="Move to trash" variant="destructive" className="h-8 w-8">
                                  <Trash2 className="h-4 w-4" />
                                </IconButton>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Move to Trash?</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    This will move the "{diagram.name}" diagram to the trash. You can restore it later.
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => moveDiagramToTrash(diagram.id!)}>Move to Trash</AlertDialogAction>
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
                  {searchTerm ? "No diagrams found" : "No diagrams yet"}
                </h2>
                <p className="text-muted-foreground mt-2 mb-4">
                  {searchTerm ? "Try a different search." : "Start from a blank diagram, or import a SQL, DBML, JSON or MongoDB / Firestore schema."}
                </p>
                {!searchTerm && (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button onClick={() => setIsCreateDialogOpen(true)}>
                      <PlusCircle className="h-4 w-4 mr-2" /> Create diagram
                    </Button>
                    <Button variant="outline" onClick={() => setIsImportDialogOpen(true)}>
                      <Import className="h-4 w-4 mr-2" /> Import diagram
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
                  aria-label="Previous page"
                >
                  Previous
                </Button>
                <span className="text-sm text-muted-foreground" aria-live="polite">
                  Page {currentPage} of {totalPages}
                </span>
                <Button
                  variant="outline"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="w-full sm:w-auto"
                  aria-label="Next page"
                >
                  Next
                </Button>
              </div>
            )}
          </TabsContent>
          <TabsContent value="trash" className="mt-6">
            {trashedDiagrams && trashedDiagrams.length > 0 ? (
              <>
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">
                  {trashedDiagrams.length} diagram{trashedDiagrams.length === 1 ? "" : "s"} in the trash
                </p>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" size="sm" className="text-destructive">
                      <Trash2 className="h-4 w-4 mr-2" /> Empty trash
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Empty the trash?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This permanently deletes {trashedDiagrams.length} diagram{trashedDiagrams.length === 1 ? "" : "s"} and their data. It can&apos;t be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        className={buttonVariants({ variant: "destructive" })}
                        onClick={() => trashedDiagrams.forEach((d) => d.id !== undefined && permanentlyDeleteDiagram(d.id))}
                      >
                        Delete {trashedDiagrams.length} permanently
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
              <Card>
                <UiTable>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Deleted At</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {trashedDiagrams.map((diagram) => (
                      <TableRow key={diagram.id}>
                        <TableCell className="font-medium">{diagram.name}</TableCell>
                        <TableCell>{formatDistanceToNow(new Date(diagram.deletedAt!), { addSuffix: true })}</TableCell>
                        <TableCell className="text-right space-x-2">
                          <Button variant="ghost" size="sm" onClick={() => restoreDiagram(diagram.id!)}>
                            <RotateCcw className="h-4 w-4 mr-2" /> Restore
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button variant="destructive" size="sm">
                                <Trash2 className="h-4 w-4 mr-2" /> Delete permanently
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  This action cannot be undone. This will permanently delete the "{diagram.name}" diagram and all of its data.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction
                                  className={buttonVariants({ variant: "destructive" })}
                                  onClick={() => permanentlyDeleteDiagram(diagram.id!)}
                                >
                                  Delete permanently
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
                <h2 className="text-xl font-semibold">Trash is empty</h2>
                <p className="text-muted-foreground mt-2">Deleted diagrams will appear here.</p>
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
        onImportDiagram={handleImportDiagram}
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