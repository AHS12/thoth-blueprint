import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { ExternalLink, Rocket, Sparkles } from "lucide-react";

interface HelpCenterDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    onStartTour: () => void;
    onViewShortcuts: () => void;
    onViewWhatsNew: () => void;
    onCheckForUpdate: () => void;
}

export function HelpCenterDialog({
    isOpen,
    onOpenChange,
    onStartTour,
    onViewShortcuts,
    onViewWhatsNew,
    onCheckForUpdate,
}: HelpCenterDialogProps) {
    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>Help Center</DialogTitle>
                    <DialogDescription>
                        Learn the editor quickly, revisit keyboard shortcuts, and discover recent improvements.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-5 py-2">
                    <section className="rounded-lg border p-4">
                        <h3 className="text-sm font-semibold">Getting Started</h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                            Start with a guided tour to see the key actions and menus in context.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            <Button
                                onClick={() => {
                                    onOpenChange(false);
                                    onStartTour();
                                }}
                            >
                                <Rocket className="mr-2 h-4 w-4" />
                                Start Guided Tour
                            </Button>
                            <Button
                                variant="outline"
                                onClick={() => {
                                    onOpenChange(false);
                                    onViewShortcuts();
                                }}
                            >
                                Keyboard Shortcuts
                            </Button>
                        </div>
                    </section>

                    <section className="rounded-lg border p-4">
                        <h3 className="text-sm font-semibold">What Changed</h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                            Existing users can quickly review release notes and then replay the tour for new capabilities.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            <Button
                                variant="outline"
                                onClick={() => {
                                    onOpenChange(false);
                                    onViewWhatsNew();
                                }}
                            >
                                <Sparkles className="mr-2 h-4 w-4" />
                                Open What's New
                            </Button>
                            <Button
                                variant="outline"
                                onClick={() => {
                                    onOpenChange(false);
                                    onCheckForUpdate();
                                }}
                            >
                                Check for Updates
                            </Button>
                        </div>
                    </section>

                    <section className="rounded-lg border p-4">
                        <h3 className="text-sm font-semibold">Find anything</h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                            Press <kbd className="rounded border px-1 text-xs">Ctrl</kbd> + <kbd className="rounded border px-1 text-xs">K</kbd> (
                            <kbd className="rounded border px-1 text-xs">⌘</kbd> <kbd className="rounded border px-1 text-xs">K</kbd> on Mac) to open the
                            command palette: every command and setting, plus your tables and diagrams, in one search.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            <Button variant="outline" asChild>
                                <a href="https://github.com/AHS12/thoth-blueprint#readme" target="_blank" rel="noreferrer">
                                    Documentation <ExternalLink className="ml-2 h-4 w-4" />
                                </a>
                            </Button>
                            <Button variant="outline" asChild>
                                <a href="https://github.com/AHS12/thoth-blueprint/issues/new/choose" target="_blank" rel="noreferrer">
                                    Report a problem <ExternalLink className="ml-2 h-4 w-4" />
                                </a>
                            </Button>
                        </div>
                    </section>
                </div>

                <DialogFooter>
                    <Button variant="outline" className="w-full" onClick={() => onOpenChange(false)}>
                        Close
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
