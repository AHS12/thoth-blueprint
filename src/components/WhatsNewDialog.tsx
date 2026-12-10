import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";

interface WhatsNewDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  markdown?: string;
  onReload?: () => void;
  onStartTour?: () => void;
}

export function WhatsNewDialog({ isOpen, onOpenChange, markdown = "", onReload, onStartTour }: WhatsNewDialogProps) {
  const { t } = useTranslation(["help", "common"]);
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent
        className="
          w-[calc(100vw-1rem)] sm:w-full
          sm:max-w-2xl md:max-w-3xl lg:max-w-4xl
          top-[max(0.5rem,env(safe-area-inset-top))] translate-y-0
          sm:top-[50%] sm:translate-y-[-50%]
          max-h-[calc(100dvh-1rem-env(safe-area-inset-top))]
          grid-rows-[auto,minmax(0,1fr),auto]
          p-4 sm:p-6
        "
      >
        <DialogHeader>
          <DialogTitle>{t("whatsNew.title")}</DialogTitle>
          <DialogDescription>
            {t("whatsNew.description")}
          </DialogDescription>
        </DialogHeader>
        {/* Scrollable content area for long release notes */}
        <div
          className="
            min-h-0 overflow-y-auto no-scrollbar
            prose dark:prose-invert max-w-none
            prose-code:before:content-none prose-code:after:content-none
            prose-code:rounded prose-code:bg-muted prose-code:px-1 prose-code:py-0.5 prose-code:font-normal
            pr-1 sm:pr-2
          "
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]}>
            {markdown}
          </ReactMarkdown>
        </div>
        <DialogFooter className="pb-[env(safe-area-inset-bottom)]">
          <div className="flex w-full flex-col gap-2 sm:flex-row">
            {onStartTour && (
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  onOpenChange(false);
                  onStartTour();
                }}
              >
                {t("whatsNew.takeTour")}
              </Button>
            )}
            {onReload ? (
              <Button onClick={onReload} className="w-full">{t("whatsNew.reloadNow")}</Button>
            ) : (
              <Button onClick={() => onOpenChange(false)} className="w-full">{t("common:actions.close")}</Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}