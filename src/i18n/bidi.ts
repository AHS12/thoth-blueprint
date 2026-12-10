const FIRST_STRONG_ISOLATE = "⁨";
const POP_DIRECTIONAL_ISOLATE = "⁩";

/**
 * Wraps text that has its own direction (a table name, file name, URL or version) so it cannot
 * reorder the sentence around it. Without this, `Deleted table "users".` in Arabic shows the quotes
 * and full stop in the wrong places. In translations, use `{{name, bdi}}`, which calls this.
 */
export function isolate(text: string): string {
  return `${FIRST_STRONG_ISOLATE}${text}${POP_DIRECTIONAL_ISOLATE}`;
}
