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
import { bugReportUrl, DOCS_URL, featureRequestUrl, QUICK_START_URL, WEBSITE_URL } from "@/lib/reportIssue";
import { storagePersistence, type StoragePersistence } from "@/lib/storagePersistence";
import { useUiStore } from "@/store/uiStore";
import { BookOpen, Bug, ExternalLink, Globe, Keyboard, Lightbulb, Megaphone, Rocket, Sparkles } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";

interface HelpCenterDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    onStartTour: () => void;
    onViewShortcuts: () => void;
    onViewWhatsNew: () => void;
    onCheckForUpdate: () => void;
}

/** Keys under `help:center.moreFeatures`, each with a `title` and a `body`. */
const MORE_FEATURES = ["zones", "bends", "draw", "reorganize", "checkpoints", "lock", "copyPaste", "convert"] as const;

const STORAGE_TEXT = {
    persistent: "center.faq.saved.persistent",
    "best-effort": "center.faq.saved.bestEffort",
    unknown: "center.faq.saved.unknown",
} as const satisfies Record<StoragePersistence, string>;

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
    const { t } = useTranslation(["help", "common"]);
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
                    <DialogTitle>{t("center.title")}</DialogTitle>
                    <DialogDescription>
                        {t("center.description")}
                    </DialogDescription>
                </DialogHeader>

                {/* Two columns on desktop, so everything fits without scrolling; one column on smaller screens. */}
                <div className="min-h-0 flex-1 overflow-y-auto pe-1">
                  <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
                    <div className="space-y-4">
                        <Section title={t("center.gettingStarted.title")}>
                            <p className="mt-1 text-sm text-muted-foreground">
                                {t("center.gettingStarted.body")}
                            </p>
                            <div className="mt-3 flex flex-wrap gap-2">
                                <Button onClick={close(onStartTour)}>
                                    <Rocket className="me-2 h-4 w-4" /> {t("center.gettingStarted.tour")}
                                </Button>
                                <Button variant="outline" onClick={close(() => useUiStore.getState().setExamplesOpen(true))}>
                                    <Sparkles className="me-2 h-4 w-4" /> {t("center.gettingStarted.example")}
                                </Button>
                                <Button variant="outline" onClick={close(onViewShortcuts)}>
                                    <Keyboard className="me-2 h-4 w-4" /> {t("center.gettingStarted.shortcuts")}
                                </Button>
                                <Button variant="outline" asChild>
                                    <a href={QUICK_START_URL} target="_blank" rel="noopener noreferrer">
                                        <BookOpen className="me-2 h-4 w-4" /> {t("center.gettingStarted.quickStart")}
                                        <ExternalLink className="ms-2 h-3.5 w-3.5 text-muted-foreground" />
                                    </a>
                                </Button>
                            </div>
                        </Section>

                        <Section title={t("center.findAnything.title")}>
                            <p className="mt-1 text-sm text-muted-foreground">
                                <Trans
                                    ns="help"
                                    i18nKey="center.findAnything.body"
                                    values={{ keys: shortcutLabel("app.commandPalette") }}
                                    components={{ kbd: <kbd className="rounded border px-1 text-xs" dir="ltr" /> }}
                                />
                            </p>
                        </Section>

                        <Section title={t("center.whatsChanged.title")}>
                            <div className="mt-3 flex flex-wrap gap-2">
                                <Button variant="outline" onClick={close(onViewWhatsNew)}>
                                    <Sparkles className="me-2 h-4 w-4" /> {t("center.whatsChanged.whatsNew")}
                                </Button>
                                <Button variant="outline" onClick={close(() => useUiStore.getState().setAnnouncementsOpen(true))}>
                                    <Megaphone className="me-2 h-4 w-4" /> {t("center.whatsChanged.announcements")}
                                </Button>
                                <Button variant="outline" onClick={close(onCheckForUpdate)}>
                                    {t("center.whatsChanged.checkForUpdates")}
                                </Button>
                            </div>
                        </Section>

                        <Section title={t("center.feedback.title")}>
                            <div className="mt-3 flex flex-wrap gap-2">
                                <Button variant="outline" asChild>
                                    <a href={bugReportUrl()} target="_blank" rel="noopener noreferrer">
                                        <Bug className="me-2 h-4 w-4" /> {t("center.feedback.reportProblem")}
                                    </a>
                                </Button>
                                <Button variant="outline" asChild>
                                    <a href={featureRequestUrl()} target="_blank" rel="noopener noreferrer">
                                        <Lightbulb className="me-2 h-4 w-4" /> {t("center.feedback.suggestFeature")}
                                    </a>
                                </Button>
                                <Button variant="outline" asChild>
                                    <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">
                                        <BookOpen className="me-2 h-4 w-4" /> {t("center.feedback.documentation")}
                                        <ExternalLink className="ms-2 h-3.5 w-3.5 text-muted-foreground" />
                                    </a>
                                </Button>
                                <Button variant="outline" asChild>
                                    <a href={WEBSITE_URL} target="_blank" rel="noopener noreferrer">
                                        <Globe className="me-2 h-4 w-4" /> {t("center.feedback.website")}
                                        <ExternalLink className="ms-2 h-3.5 w-3.5 text-muted-foreground" />
                                    </a>
                                </Button>
                            </div>
                        </Section>
                    </div>
                    <div className="space-y-4">
                        <Section title={t("center.moreFeatures.title")}>
                            <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                                {MORE_FEATURES.map((feature) => (
                                    <li key={feature}>
                                        <Trans
                                            ns="help"
                                            i18nKey="center.moreFeatures.item"
                                            values={{
                                                title: t(`center.moreFeatures.${feature}.title`),
                                                body: t(`center.moreFeatures.${feature}.body`),
                                            }}
                                            components={{ title: <span className="font-medium text-foreground" /> }}
                                        />
                                    </li>
                                ))}
                            </ul>
                        </Section>

                        <Section title={t("center.faq.title")}>
                            <div className="mt-1">
                                <Faq question={t("center.faq.saved.question")}>
                                    <p>
                                        {t("center.faq.saved.answer")} {t(STORAGE_TEXT[storage])}
                                    </p>
                                </Faq>
                                <Faq question={t("center.faq.backup.question")}>
                                    <p>
                                        {t("center.faq.backup.answer")}
                                    </p>
                                    <Button size="sm" variant="outline" onClick={() => void exportDbToJson()}>
                                        {t("center.faq.backup.action")}
                                    </Button>
                                </Faq>
                                <Faq question={t("center.faq.offline.question")}>
                                    <p>
                                        {t("center.faq.offline.answer")}
                                    </p>
                                </Faq>
                                <Faq question={t("center.faq.assistant.question")}>
                                    <p>
                                        {t("center.faq.assistant.answer")}
                                    </p>
                                </Faq>
                                <Faq question={t("center.faq.support.question")}>
                                    <p>
                                        {t("center.faq.support.answer")}
                                    </p>
                                </Faq>
                            </div>
                        </Section>
                    </div>
                  </div>
                </div>

                <DialogFooter>
                    <Button variant="outline" className="w-full" onClick={() => onOpenChange(false)}>
                        {t("common:actions.close")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
