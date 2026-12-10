import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useActiveAnnouncements } from "@/lib/announcements/feed";
import { useUiStore } from "@/store/uiStore";
import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { KIND_ICON } from "./kindIcon";

/** Every current announcement, including dismissed ones (Help → Announcements). */
export function AnnouncementsDialog() {
  const open = useUiStore((state) => state.announcementsOpen);
  const setOpen = useUiStore((state) => state.setAnnouncementsOpen);
  const items = useActiveAnnouncements();
  const { t } = useTranslation("onboarding");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("announcements.title")}</DialogTitle>
          <DialogDescription>{t("announcements.description")}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          {items.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              {t("announcements.empty")}
            </p>
          ) : (
            items.map((item) => {
              const Icon = KIND_ICON[item.kind];
              return (
                <article key={item.id} className="rounded-lg border p-4">
                  <div className="flex items-start gap-2">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold">{item.title}</h3>
                      {item.body && <p className="mt-1 text-sm text-muted-foreground">{item.body}</p>}
                      {item.cta && (
                        <Button size="sm" variant="outline" className="mt-3" asChild>
                          <a href={item.cta.url} target="_blank" rel="noopener noreferrer">
                            {item.cta.label} <ExternalLink className="ms-1.5 h-3.5 w-3.5" aria-hidden />
                          </a>
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
