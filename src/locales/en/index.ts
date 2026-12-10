/**
 * The English source text, bundled with the app so it is always there and is the fallback for
 * any key another language lacks. Add a namespace here when you add `en/<namespace>.json`; the
 * other languages pick it up from their folders automatically.
 */
import common from "./common.json";

export const en = {
  common,
} as const;

export type Namespace = keyof typeof en;
export const NAMESPACES = Object.keys(en) as Namespace[];
