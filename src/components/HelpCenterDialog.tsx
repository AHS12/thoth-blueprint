import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { exportDbToJson } from "@/lib/backup";
import { shortcutLabel } from "@/lib/commands/shortcuts";
import { bugReportUrl, featureRequestUrl, REPOSITORY_URL } from "@/lib/reportIssue";
import { storagePersistence, type StoragePersistence } from "@/lib/storagePersistence";
import { useUiStore } from "@/store/uiStore";
import { Bug, ExternalLink, Keyboard, Lightbulb, Megaphone, Rocket, Sparkles } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

interface HelpCenterDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    onStartTour: () => void;
    onViewShortcuts: () => void;
    onViewWhatsNew: () => void;
    onCheckForUpdate: () => void;
}

const MORE_FEATURES: { title: string; body: string }[] = [
    { title: "Zones and notes", body: "Group related tables in a zone and lock it, or pin a note to explain a part of the schema." },
    { title: "Auto reorganize", body: "The layout button under the zoom controls tidies the diagram around its relationships." },
    { title: "Checkpoints", body: "Snapshots are taken as you work. Open the checkpoint count under the diagram name to preview or restore one." },
    { title: "Lock", body: "Lock a diagram while you review it, so nothing moves or changes by accident." },
    { title: "Copy and paste", body: "Copy tables between diagrams, including their columns and indexes." },
    { title: "Convert", body: "Turn a SQL diagram into MongoDB or Firestore collections from the File menu." },
];

const STORAGE_TEXT: Record<StoragePersistence, string> = {
    persistent: "This browser has agreed to keep them: it won't clear them on its own when space runs low.",
    "best-effort": "The browser may clear site data when space runs low or if you clear your browsing data, so keep a backup.",
    unknown: "Clearing your browsing data removes them, so keep a backup.",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="rounded-lg border p-4">
            <h3 className="text-sm font-semibold">{title}</h3>
            {children}
        </section>
    );
}

function Faq({ question, children }: { question: string; children: ReactNode }) {
    return (
        <details className="group border-b py-2 last:border-b-0">
            <summary className="cursor-pointer list-none text-sm font-medium marker:hidden after:float-right after:text-muted-foreground after:content-['+'] group-open:after:content-['−']">
                {question}
            </summary>
            <div className="mt-2 space-y-2 text-sm text-muted-foreground">{children}</div>
        </details>
    );
}

export function HelpCenterDialog({
    isOpen,
    onOpenChange,
    onStartTour,
    onViewShortcuts,
    onViewWhatsNew,
    onCheckForUpdate,
}: HelpCenterDialogProps) {
    const [storage, setStorage] = useState<StoragePersistence>("unknown");
    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        void storagePersistence().then((value) => {
            if (!cancelled) setStorage(value);
        });
        return () => {
            cancelled = true;
        };
    }, [isOpen]);

    const close = (then: () => void) => () => {
        onOpenChange(false);
        then();
    };

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] flex-col sm:max-w-xl lg:max-w-5xl">
                <DialogHeader>
                    <DialogTitle>Help Center</DialogTitle>
                    <DialogDescription>
                        Get started, find features, and get answers about your data.
                    </DialogDescription>
                </DialogHeader>

                {/* Two columns on desktop, so everything fits without scrolling; one column on smaller screens. */}
                <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                  <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
                    <div className="space-y-4">
                        <Section title="Getting started">
                            <p className="mt-1 text-sm text-muted-foreground">
                                A short tour shows where things are. An example diagram shows what a finished schema looks like.
                            </p>
                            <div className="mt-3 flex flex-wrap gap-2">
                                <Button onClick={close(onStartTour)}>
                                    <Rocket className="mr-2 h-4 w-4" /> Take the tour
                                </Button>
                                <Button variant="outline" onClick={close(() => useUiStore.getState().setExamplesOpen(true))}>
                                    <Sparkles className="mr-2 h-4 w-4" /> Open an example
                                </Button>
                                <Button variant="outline" onClick={close(onViewShortcuts)}>
                                    <Keyboard className="mr-2 h-4 w-4" /> Keyboard shortcuts
                                </Button>
                            </div>
                        </Section>

                        <Section title="Find anything">
                            <p className="mt-1 text-sm text-muted-foreground">
                                Press <kbd className="rounded border px-1 text-xs" dir="ltr">{shortcutLabel("app.commandPalette")}</kbd> to open the
                                command palette: every command and setting, plus your tables and diagrams, in one search.
                            </p>
                        </Section>

                        <Section title="What's changed">
                            <div className="mt-3 flex flex-wrap gap-2">
                                <Button variant="outline" onClick={close(onViewWhatsNew)}>
                                    <Sparkles className="mr-2 h-4 w-4" /> What's New
                                </Button>
                                <Button variant="outline" onClick={close(() => useUiStore.getState().setAnnouncementsOpen(true))}>
                                    <Megaphone className="mr-2 h-4 w-4" /> Announcements
                                </Button>
                                <Button variant="outline" onClick={close(onCheckForUpdate)}>
                                    Check for updates
                                </Button>
                            </div>
                        </Section>

                        <Section title="Get help or give feedback">
                            <div className="mt-3 flex flex-wrap gap-2">
                                <Button variant="outline" asChild>
                                    <a href={bugReportUrl()} target="_blank" rel="noopener noreferrer">
                                        <Bug className="mr-2 h-4 w-4" /> Report a problem
                                    </a>
                                </Button>
                                <Button variant="outline" asChild>
                                    <a href={featureRequestUrl()} target="_blank" rel="noopener noreferrer">
                                        <Lightbulb className="mr-2 h-4 w-4" /> Suggest a feature
                                    </a>
                                </Button>
                                <Button variant="outline" asChild>
                                    <a href={`${REPOSITORY_URL}#readme`} target="_blank" rel="noopener noreferrer">
                                        Documentation <ExternalLink className="ml-2 h-4 w-4" />
                                    </a>
                                </Button>
                            </div>
                        </Section>
                    </div>
                    <div className="space-y-4">
                        <Section title="More features">
                            <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                                {MORE_FEATURES.map((feature) => (
                                    <li key={feature.title}>
                                        <span className="font-medium text-foreground">{feature.title}:</span> {feature.body}
                                    </li>
                                ))}
                            </ul>
                        </Section>

                        <Section title="Questions">
                            <div className="mt-1">
                                <Faq question="Where are my diagrams saved?">
                                    <p>
                                        In this browser, on this device. Nothing is uploaded and there is no account. {STORAGE_TEXT[storage]}
                                    </p>
                                </Faq>
                                <Faq question="How do I back up or move to another device?">
                                    <p>
                                        Download a backup of every diagram, then use Restore backup in the gallery's Settings menu on the
                                        other device or browser. To share a single diagram, export it as JSON from its File menu.
                                    </p>
                                    <Button size="sm" variant="outline" onClick={() => void exportDbToJson()}>
                                        Back up all data now
                                    </Button>
                                </Faq>
                                <Faq question="Does it work offline?">
                                    <p>
                                        Yes. After the first visit, the app works without a connection. Install it from the Settings menu to open
                                        it like a desktop app.
                                    </p>
                                </Faq>
                                <Faq question="What does the schema assistant send, and to whom?">
                                    <p>
                                        Only when you send a message: your message and the relevant part of the schema (table and column
                                        definitions, not data) go to the provider you picked, with your own API key. With Ollama or LM Studio
                                        nothing leaves your computer.
                                    </p>
                                </Faq>
                                <Faq question="Which databases and frameworks are supported?">
                                    <p>
                                        MySQL, PostgreSQL, SQLite, SQL Server, MongoDB, Firestore, Supabase and PocketBase. Generate Code
                                        (File menu) lists every framework for the diagram's database.
                                    </p>
                                </Faq>
                            </div>
                        </Section>
                    </div>
                  </div>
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
