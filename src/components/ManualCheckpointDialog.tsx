import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

interface ManualCheckpointDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    onCreate: (label?: string) => Promise<void>;
}

export function ManualCheckpointDialog({
    isOpen,
    onOpenChange,
    onCreate,
}: ManualCheckpointDialogProps) {
    const { t } = useTranslation(["checkpoints", "common"]);
    const [label, setLabel] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!isOpen) {
            setLabel("");
            setIsSubmitting(false);
        }
    }, [isOpen]);

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{t("createCheckpoint")}</DialogTitle>
                    <DialogDescription>
                        {t("manual.description")}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-2">
                    <Input
                        placeholder={t("manual.placeholder")}
                        value={label}
                        maxLength={120}
                        onChange={(event) => setLabel(event.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">
                        {t("manual.hint")}
                    </p>
                </div>

                <DialogFooter>
                    <Button variant="outline" disabled={isSubmitting} onClick={() => onOpenChange(false)}>
                        {t("common:actions.cancel")}
                    </Button>
                    <Button
                        disabled={isSubmitting}
                        onClick={async () => {
                            setIsSubmitting(true);
                            await onCreate(label);
                            setIsSubmitting(false);
                        }}
                    >
                        {isSubmitting ? t("creating") : t("createCheckpoint")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
