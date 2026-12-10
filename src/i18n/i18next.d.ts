import "i18next";
import type { en } from "@/locales/en";

// Keys are typed from the English files, so a mistyped key fails `pnpm type-check`.
declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "common";
    resources: typeof en;
    interpolationFormatTypeMap: {
      /** Wraps a schema name, file name or other identifier in a bidi isolate (see bidi.ts). */
      bdi: string;
    };
  }
}
