import { z } from "zod";
import { WEBSITE_URL } from "@/lib/reportIssue";

/**
 * The announcements feed (`public/announcements.json`). Dated news that is published without a
 * release, unlike What's New. Text is plain (no HTML or markdown) and links must be on the allowlist,
 * so the feed can't inject anything into the page.
 */

// The website's host comes from WEBSITE_URL, so a domain change is made in one place.
const ALLOWED_LINK_HOSTS = ["thoth-blueprint.vercel.app", new URL(WEBSITE_URL).hostname, "github.com", "thoth-flow.ahs12.xyz"];

const safeUrl = z
  .string()
  .url()
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && ALLOWED_LINK_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
    } catch {
      return false;
    }
  }, "Links must be https and on an allowed site");

const text = (max: number) => z.string().trim().min(1).max(max);

const translation = z
  .object({
    title: text(80).optional(),
    body: text(200).optional(),
    cta: z.object({ label: text(24).optional() }).optional(),
  })
  .strict();

export const announcementSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{2,63}$/, "Use lowercase letters, digits and dashes"),
  kind: z.enum(["info", "launch", "warning"]).default("info"),
  title: text(80),
  body: text(200).optional(),
  cta: z.object({ label: text(24), url: safeUrl }).optional(),
  startsAt: z.string().datetime({ offset: true }).optional(),
  endsAt: z.string().datetime({ offset: true }).optional(),
  placement: z.array(z.enum(["gallery", "editor"])).min(1).default(["gallery"]),
  priority: z.number().int().min(0).max(100).default(0),
  dismissible: z.boolean().default(true),
  audience: z
    .object({
      platforms: z.array(z.enum(["web", "pwa", "desktop"])).min(1).optional(),
      minVersion: z.string().optional(),
      maxVersion: z.string().optional(),
      users: z.enum(["all", "new", "returning"]).default("all"),
    })
    .default({ users: "all" }),
  translations: z.record(z.string(), translation).optional(),
});

export type Announcement = z.infer<typeof announcementSchema>;

/**
 * Validates a feed entry by entry: one bad entry is dropped, the rest still show. An unknown feed
 * `version` means "made for a newer app": show nothing.
 */
export function parseFeed(raw: unknown): Announcement[] {
  if (!raw || typeof raw !== "object") return [];
  const { version, announcements } = raw as { version?: unknown; announcements?: unknown };
  if (version !== 1 || !Array.isArray(announcements)) return [];
  const valid: Announcement[] = [];
  for (const entry of announcements) {
    const result = announcementSchema.safeParse(entry);
    if (result.success) valid.push(result.data);
    else console.debug("Skipped an invalid announcement:", result.error.issues[0]?.message);
  }
  return valid;
}
