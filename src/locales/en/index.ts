/**
 * The English source text, bundled with the app so it is always there and is the fallback for
 * any key another language lacks. Add a namespace here when you add `en/<namespace>.json`; the
 * other languages pick it up from their folders automatically.
 */
import ai from "./ai.json";
import checkpoints from "./checkpoints.json";
import codegen from "./codegen.json";
import commands from "./commands.json";
import common from "./common.json";
import convert from "./convert.json";
import document from "./document.json";
import editor from "./editor.json";
import gallery from "./gallery.json";
import help from "./help.json";
import io from "./io.json";
import onboarding from "./onboarding.json";
import pwa from "./pwa.json";
import schema from "./schema.json";
import settings from "./settings.json";

export const en = {
  common,
  settings,
  commands,
  editor,
  gallery,
  onboarding,
  help,
  pwa,
  schema,
  document,
  convert,
  io,
  codegen,
  checkpoints,
  ai,
} as const;

export type Namespace = keyof typeof en;
export const NAMESPACES = Object.keys(en) as Namespace[];
