# Announcements

Announcements tell users about news that isn't a release of the app: a desktop app, a new website, an
important fix. They are published without shipping a new version. What's New (`public/whats-new.md`)
stays the place for per-version release notes.

## How it works

- The app fetches `public/announcements.json` (served at `/announcements.json`) shortly after start-up,
  when the browser is idle, and again when the tab comes back after six hours or more.
- The request carries nothing about the user or their diagrams (no cookies, no query string).
- The service worker serves the last copy when offline; the app also keeps the last valid feed in
  `localStorage`. A failed fetch is silent.
- At most one banner shows at a time: above the gallery, or as one slim line above the editor for
  important items (`priority` 10 or more, or `kind: "warning"`). It never covers the canvas.
- Help → Announcements (and the gallery's Settings menu) lists every current announcement, including
  dismissed ones. The Help menu shows a dot while there's one the user hasn't dismissed.
- A brand-new visitor's first session shows only warnings, or announcements with `"users": "new"`.
- Dismissing (×) hides an announcement on that device for good: after feed refreshes, app updates,
  and even if the entry is edited, withdrawn and published again. To show something new to people
  who dismissed an earlier announcement, publish it under a new `id`. Entries with
  `"dismissible": false` have no × and can't be dismissed.

## Publishing

1. Add an entry to `public/announcements.json` with a new `id` (a date and a slug, for example
   `2027-01-desktop-launch`), a date window and an audience.
2. Check it locally on a fresh origin (for example `http://news-test.localhost:8080`): the banner shows,
   dismissing survives a reload, it's hidden after `endsAt` and on platforms it doesn't target.
3. Deploy. To withdraw it, remove the entry or move `endsAt` into the past, and deploy again.

## Format

```jsonc
{
  "version": 1,
  "announcements": [
    {
      "id": "2027-01-desktop-launch",          // lowercase letters, digits and dashes
      "kind": "launch",                         // "info" | "launch" | "warning"
      "title": "ThothBlueprint for desktop is here",   // up to 80 characters, plain text
      "body": "Native app for Windows, macOS and Linux.", // optional, up to 200 characters
      "cta": { "label": "Download", "url": "https://thoth-blueprint.vercel.app/download" },
      "startsAt": "2027-01-15T00:00:00Z",       // optional, ISO 8601 with a time zone
      "endsAt": "2027-02-15T00:00:00Z",         // optional
      "placement": ["gallery", "editor"],       // default ["gallery"]
      "priority": 10,                           // 0-100, default 0; the editor only shows 10+
      "dismissible": true,                      // default true
      "audience": {                             // all optional; every given field must match
        "platforms": ["web", "pwa"],            // "web" | "pwa" | "desktop"
        "minVersion": "0.2.0",
        "maxVersion": "0.9.99",
        "users": "all"                          // "all" | "new" | "returning"
      },
      "translations": {                         // optional, per language code; partial is fine
        "de": { "title": "ThothBlueprint für den Desktop ist da" }
      }
    }
  ]
}
```

- Text is plain: no HTML or markdown.
- Button links must be `https` and on an allowed site (`thoth-blueprint.vercel.app`, `github.com`,
  `thoth-flow.ahs12.xyz`); add others in `src/lib/announcements/schema.ts`. A link that isn't allowed
  drops that entry.
- An entry that doesn't match the format is skipped; the others still show. A feed whose `version` isn't
  `1` shows nothing.

## Self-hosting

Self-hosted builds show whatever `public/announcements.json` they were built with. To turn
announcements off, build with `VITE_ANNOUNCEMENTS_URL=""`. To read another feed, set it to that URL
(it must allow cross-origin requests).

A desktop build sets `THOTH_PLATFORM=desktop` at build time, so `"platforms": ["web", "pwa"]` entries,
such as "download the desktop app", are not shown inside it. It has no web origin of its own, so it also
sets `VITE_ANNOUNCEMENTS_URL=https://thoth-blueprint.vercel.app/announcements.json` (the production feed
is served with `Access-Control-Allow-Origin: *` for this).
