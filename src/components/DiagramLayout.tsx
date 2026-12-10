import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useLocaleDirection } from "@/i18n/hooks";
import { cn } from "@/lib/utils";
import { Menu } from "lucide-react";
import { type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { type ImperativePanelHandle } from "react-resizable-panels";

interface DiagramLayoutProps {
  sidebarContent: ReactNode;
  diagramContent: ReactNode;
  /** Rendered above the diagram canvas (e.g. floating AI assistant). */
  diagramOverlay?: ReactNode;
  /** A one-line bar above the whole editor (an important announcement), or nothing. */
  topBar?: ReactNode;
  isSidebarOpen: boolean;
  setIsSidebarOpen: (open: boolean) => void;
  handleOpenSidebar: () => void;
  isSidebarCollapsed: boolean;
  sidebarPanelRef: RefObject<ImperativePanelHandle>;
  onCollapse: () => void;
  onExpand: () => void;
}

export function DiagramLayout({
  sidebarContent,
  diagramContent,
  diagramOverlay,
  topBar,
  isSidebarOpen,
  setIsSidebarOpen,
  handleOpenSidebar,
  isSidebarCollapsed,
  sidebarPanelRef,
  onCollapse,
  onExpand,
}: DiagramLayoutProps) {
  const { t } = useTranslation("editor");
  const dir = useLocaleDirection();
  return (
    <>
      <div className="lg:hidden">
        <Sheet open={isSidebarOpen} onOpenChange={setIsSidebarOpen}>
          {/* The sheet's close button sits top-right: keep the sidebar header's search button clear of it. */}
          <SheetContent side={dir === "rtl" ? "right" : "left"} className="p-0 w-[min(94vw,400px)] flex [&_[data-sidebar-header]]:pe-10">
            <SheetHeader className="sr-only">
              <SheetTitle>{t("layout.sidebar")}</SheetTitle>
            </SheetHeader>
            {sidebarContent}
          </SheetContent>
        </Sheet>
      </div>

      {/* An important announcement sits above the editor as one slim line, never over the canvas. */}
      <div className="flex h-[100dvh] w-full flex-col">
      {topBar}
      <ResizablePanelGroup
        direction="horizontal"
        // dvh, not vh: on phones 100vh is taller than the visible area while the
        // browser's address bar shows, which lets the page scroll and pushes
        // the top-left menu button (and the bottom controls) out of view.
        className="!h-auto min-h-0 w-full flex-1"
        autoSaveId="sidebar-layout"
      >
        <ResizablePanel
          ref={sidebarPanelRef}
          defaultSize={25}
          collapsible
          collapsedSize={0}
          minSize={20}
          maxSize={40}
          className="hidden lg:block"
          onCollapse={onCollapse}
          onExpand={onExpand}
        >
          {sidebarContent}
        </ResizablePanel>
        <ResizableHandle
          withHandle
          className={cn("hidden lg:flex", isSidebarCollapsed && "hidden")}
        />
        <ResizablePanel defaultSize={75}>
          <div className="flex h-full items-center justify-center relative">
            <div className="absolute top-4 start-4 z-10 lg:hidden">
              <Button
                size="icon"
                variant="outline"
                onClick={() => setIsSidebarOpen(true)}
                data-tour="editor-open-sidebar"
                aria-label={t("layout.openSidebar")}
                title={t("layout.openSidebar")}
              >
                <Menu className="h-5 w-5" />
              </Button>
            </div>

            {isSidebarCollapsed && (
              <div className="absolute top-4 start-4 z-10 hidden lg:block">
                <Button
                  size="icon"
                  variant="outline"
                  onClick={handleOpenSidebar}
                  data-tour="editor-open-sidebar"
                  aria-label={t("layout.showSidebar")}
                  title={t("layout.showSidebar")}
                >
                  <Menu className="h-5 w-5" />
                </Button>
              </div>
            )}

            {diagramContent}
            {diagramOverlay}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
      </div>
    </>
  );
}