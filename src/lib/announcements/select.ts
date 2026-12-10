import { type Announcement } from "./schema";

export type AnnouncementPlatform = "web" | "pwa" | "desktop";
export type AnnouncementPlacement = "gallery" | "editor";

export interface SelectContext {
  now: Date;
  platform: AnnouncementPlatform;
  appVersion: string;
  cohort: "new" | "returning";
  language: string;
  dismissed: ReadonlySet<string>;
}

/** An announcement with its text in the current language (falling back to English field by field). */
export interface LocalizedAnnouncement extends Announcement {
  dismissed: boolean;
}

/** Compares dotted versions numerically ("0.10.0" > "0.9.2"); missing parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.+-]/).map((part) => Number.parseInt(part, 10) || 0);
  const pb = b.split(/[.+-]/).map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function isActive(item: Announcement, ctx: SelectContext): boolean {
  if (item.startsAt && new Date(item.startsAt) > ctx.now) return false;
  if (item.endsAt && new Date(item.endsAt) <= ctx.now) return false;
  const { platforms, minVersion, maxVersion, users } = item.audience;
  if (platforms && !platforms.includes(ctx.platform)) return false;
  if (minVersion && compareVersions(ctx.appVersion, minVersion) < 0) return false;
  if (maxVersion && compareVersions(ctx.appVersion, maxVersion) > 0) return false;
  if (users !== "all" && users !== ctx.cohort) return false;
  return true;
}

function localize(item: Announcement, language: string): Announcement {
  const t = item.translations?.[language] ?? item.translations?.[language.split("-")[0] ?? ""];
  if (!t) return item;
  return {
    ...item,
    title: t.title ?? item.title,
    ...(item.body !== undefined || t.body !== undefined ? { body: t.body ?? item.body } : {}),
    ...(item.cta ? { cta: { ...item.cta, label: t.cta?.label ?? item.cta.label } } : {}),
  };
}

/** Every announcement that applies right now, newest and most important first. */
export function activeAnnouncements(feed: readonly Announcement[], ctx: SelectContext): LocalizedAnnouncement[] {
  return feed
    .filter((item) => isActive(item, ctx))
    .map((item) => ({ ...localize(item, ctx.language), dismissed: item.dismissible && ctx.dismissed.has(item.id) }))
    .sort((a, b) => b.priority - a.priority || (b.startsAt ?? "").localeCompare(a.startsAt ?? ""));
}

/**
 * The one banner to show in a placement, if any. The editor stays quiet: only important items
 * (priority 10 or more, or warnings) appear there.
 */
export function bannerFor(items: readonly LocalizedAnnouncement[], placement: AnnouncementPlacement): LocalizedAnnouncement | null {
  return (
    items.find(
      (item) =>
        !item.dismissed &&
        item.placement.includes(placement) &&
        (placement === "gallery" || item.priority >= 10 || item.kind === "warning"),
    ) ?? null
  );
}
