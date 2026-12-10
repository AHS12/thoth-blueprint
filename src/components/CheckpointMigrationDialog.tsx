import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { useTranslation } from "react-i18next";

interface CheckpointMigrationDialogProps {
    isOpen: boolean;
    isProcessing?: boolean;
    onEnableNow: () => void;
    onLater: () => void;
}

export function CheckpointMigrationDialog({
    isOpen,
    isProcessing = false,
    onEnableNow,
    onLater,
}: CheckpointMigrationDialogProps) {
    const { t } = useTranslation("checkpoints");
    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onLater()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{t("migration.title")}</DialogTitle>
                    <DialogDescription>
                        {t("migration.description")}
                    </DialogDescription>
                </DialogHeader>

                <div className="text-sm text-muted-foreground">
                    {t("migration.laterHint")}
                </div>

                <DialogFooter>
                    <div className="flex w-full flex-col gap-2 sm:flex-row">
                        <Button
                            variant="outline"
                            className="w-full"
                            disabled={isProcessing}
                            onClick={onLater}
                        >
                            {t("migration.later")}
                        </Button>
                        <Button className="w-full" disabled={isProcessing} onClick={onEnableNow}>
                            {isProcessing ? t("migration.preparing") : t("migration.enable")}
                        </Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
