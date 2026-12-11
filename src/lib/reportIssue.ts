/**
 * Links to the project's GitHub issue forms, with what we know prefilled. Only the app version, the
 * build and a short error message go into the URL, never diagram content: the person sees and can
 * edit everything on GitHub before submitting.
 */
export const REPOSITORY_URL = "https://github.com/AHS12/thoth-blueprint";
export const APP_URL = "https://thoth-blueprint.vercel.app";
/** The project website: what the app does, the guides, the blog and the changelog. */
export const WEBSITE_URL = "https://thoth-blueprint.ahs12.xyz";
/** The guides on the project website: importing, exporting, the assistant, backups and hosting. */
export const DOCS_URL = `${WEBSITE_URL}/docs/`;
/** The five-minute first guide: open an example, edit it, connect two tables, export. */
export const QUICK_START_URL = `${DOCS_URL}start/quick-start/`;
/** The guide to connecting a provider, with the Ollama and LM Studio browser-access steps. */
export const ASSISTANT_SETUP_URL = `${DOCS_URL}assistant/setup/`;

function appBuild(): string {
  const version = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "unknown";
  const hash = typeof __GIT_HASH__ !== "undefined" ? __GIT_HASH__ : "";
  return hash ? `${version} ${hash}` : version;
}

function browserSummary(): string {
  const ua = navigator.userAgent;
  const browsers: [string, RegExp][] = [
    ["Edge", /Edg\/([\d.]+)/],
    ["Firefox", /Firefox\/([\d.]+)/],
    ["Chrome", /Chrome\/([\d.]+)/],
    ["Safari", /Version\/([\d.]+).*Safari/],
  ];
  let browser = "Unknown browser";
  for (const [name, pattern] of browsers) {
    const match = pattern.exec(ua);
    if (match) {
      browser = `${name} ${match[1] ?? ""}`.trim();
      break;
    }
  }
  const platform = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac/.test(ua) ? "macOS"
    : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return platform ? `${browser} on ${platform}` : browser;
}

/** The bug report form, optionally with an error message (trimmed) already filled in. */
export function bugReportUrl(errorMessage?: string): string {
  const params = new URLSearchParams({ template: "bug_report.yml", "app-version": appBuild() });
  const notes = [`Browser: ${browserSummary()}`];
  if (errorMessage) {
    params.set("title", `[Bug]: ${errorMessage.slice(0, 80)}`);
    notes.push(`Error: ${errorMessage.slice(0, 500)}`);
  }
  params.set("notes", notes.join("\n"));
  return `${REPOSITORY_URL}/issues/new?${params.toString()}`;
}

export function featureRequestUrl(): string {
  return `${REPOSITORY_URL}/issues/new?template=feature_request.yml`;
}
