import { Button } from "@/components/ui/button";
import { useActiveAnnouncements, useAnnouncementsStore } from "@/lib/announcements/feed";
import { bannerFor, type AnnouncementPlacement, type LocalizedAnnouncement } from "@/lib/announcements/select";
import { isFirstSession } from "@/lib/firstRun";
import { cn } from "@/lib/utils";
import { ExternalLink, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { KIND_ICON } from "./kindIcon";

const KIND_STYLE: Record<LocalizedAnnouncement["kind"], string> = {
  info: "border-sky-500/30 bg-sky-500/10",
  launch: "border-primary/30 bg-primary/10",
  warning: "border-amber-500/40 bg-amber-500/10",
};

/**
 * The one current announcement for a placement: a banner above the gallery, or a slim one-line bar
 * above the editor (never over the canvas). Renders nothing when there's nothing to say.
 */
export function AnnouncementBanner({ placement }: { placement: AnnouncementPlacement }) {
  const { t } = useTranslation("onboarding");
  const items = useActiveAnnouncements();
  const dismiss = useAnnouncementsStore((state) => state.dismiss);
  const item = bannerFor(items, placement);
  if (!item) return null;
  // A brand-new visitor's first session belongs to the welcome: only warnings, or news meant for
  // new users, appear then.
  if (isFirstSession() && item.kind !== "warning" && item.audience.users !== "new") return null;

  const Icon = KIND_ICON[item.kind];
  const slim = placement === "editor";

  return (
    <div
      role="region"
      aria-label={t("announcements.bannerLabel")}
      className={cn(
        "flex items-center gap-3 border text-sm",
        KIND_STYLE[item.kind],
        slim ? "rounded-none border-x-0 border-t-0 px-3 py-1.5" : "rounded-lg px-4 py-3",
      )}
    >
      <Icon className={cn("shrink-0", slim ? "h-4 w-4" : "h-5 w-5")} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className={cn("font-medium", slim && "truncate")}>{item.title}</p>
        {!slim && item.body && <p className="mt-0.5 hidden text-muted-foreground min-[400px]:block">{item.body}</p>}
      </div>
      {item.cta && (
        <Button size="sm" variant={slim ? "ghost" : "outline"} className={cn("shrink-0", slim && "h-7")} asChild>
          <a href={item.cta.url} target="_blank" rel="noopener noreferrer">
            {item.cta.label}
            <ExternalLink className="ms-1.5 h-3.5 w-3.5" aria-hidden />
          </a>
        </Button>
      )}
      {item.dismissible && (
        <button
          type="button"
          onClick={() => dismiss(item.id)}
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-background/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t("announcements.dismiss")}
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
