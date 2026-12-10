---
name: i18n
description: Add or change interface text, translations, languages or right-to-left layout. Use whenever a change adds or edits text a user reads (labels, buttons, menus, dialogs, toasts, errors), touches src/locales or src/i18n, adds a language, or adds Tailwind left/right spacing or positioning.
---

# Interface translation (i18n) and right-to-left layout

## Read First

- `src/i18n/index.ts`: setup before the first render, language detection, `setLanguage()`, the `bdi` and
  `number` formatters. `src/i18n/locales.ts`: the language registry (`dir`, `reviewed`).
- `src/i18n/format.ts` and `src/i18n/hooks.ts`: dates, relative times, numbers and lists; `useFormat()`,
  `useLocaleDirection()`.
- `src/locales/en/*.json`: the English source, one file per namespace; `src/locales/en/index.ts` lists them.
- `scripts/i18n-check.mjs` (`pnpm i18n:check`) and the `i18next/no-literal-string` block in
  `eslint.config.js`.
- `docs/translating.md`: how to add a language or fix a translation.

## What is translated, and what never is

Translate text a person reads that we wrote: labels, buttons, menus, headings, descriptions, placeholders,
`title`/`aria-label`/`alt`, toasts, empty states, confirmations, errors.

Never translate: keyboard shortcut keys and chips (only the description next to them), digits (always 0–9),
code, SQL/DBML keywords and data types, product, framework and format names, generated output (SQL, DBML,
migrations, code comments), default identifiers written into a diagram, parser messages from
`src/lib/importer/*` (show them as detail under a translated lead sentence), the AI system prompt, messages the
app writes into AI chat history, console logs, and What's New/changelog content.

## Change Rules

1. **No literal interface text in JSX.** Use `const { t } = useTranslation(["<ns>", "common"])` and list every
   namespace the component uses; `t("common:actions.save")` for shared words. Lint fails on literal text in
   `src/components/**` and `src/pages/**`.
2. **Outside React** (`lib/`, `store/`, toast helpers): `i18n.t("<ns>:key")` from `@/i18n`. Never import i18n
   into `src/workers/*` or parsers; return data or codes and translate in the UI.
3. **Keys** are semantic and nested by where the text is used (`trash.emptyConfirm.title`), not by its
   wording. Add the English text to `src/locales/en/<ns>.json`; a new namespace also needs a line in
   `src/locales/en/index.ts`. Keys are type-checked.
4. **Plurals:** `x_one` / `x_other` in English and `t("x", { count })`. Never `n === 1 ? "" : "s"`.
5. **No sentence assembly.** One key per complete sentence with named placeholders; join independent
   pieces with `formatList`. Word order differs between languages.
6. **Placeholders:** `{{name, bdi}}` for identifiers inside sentences (table, column, file names, URLs, versions);
   `{{count, number}}` when the number should be grouped. Dates and times go through `useFormat()`.
7. **Rich text** (links, `<kbd>`, `<strong>`, `<code>` inside a sentence): `<Trans>` with named components.
8. **Config arrays** built at module scope store keys (`labelKey`), translated at render; add `t` to the
   deps of any `useMemo` that builds translated text.
9. **Right-to-left:** use logical Tailwind classes only: `ms-`/`me-`, `ps-`/`pe-`, `start-`/`end-`,
   `text-start`/`text-end`, `border-s`/`border-e`, `rounded-s`/`rounded-e`; add `rtl:space-x-reverse` next to
   `space-x-*`. `i18n:check` fails on `ml-`, `pr-`, `left-`, `text-left` and similar in components.
   Centring (`left-1/2` with `-translate-x-1/2`) is fine. Direction icons (chevrons, back/forward arrows)
   get `rtl:-scale-x-100`.
10. **Text from workers, parsers and lib code.** Workers and parsers have no i18n: they report fixed
    English labels (import progress, codegen stages and warnings), which the UI maps to keys
    (`localizeProgressLabel` in `store/importJob.ts`, `stageLabel`/`warningLabel` in `CodeGenerationPanel`).
    Keep those strings and the maps in step when you change one. Lib code that only runs in the UI
    (`lib/document`, `lib/ai`, `lib/pocketbase`) throws `new Error(i18n.t(...))` for messages people read.
    Messages the app writes into AI chat history stay English and are translated when shown
    (`localizeAppMessage` in `AiChatTab`).
11. **Default names written into data** (a new zone, note, imported or untitled diagram) are translated
    once, when created; after that they are user content.
12. **`globals.css` overrides** (such as the `.sidebar-scaled` spacing rules) must use the same logical
    classes and properties (`.ps-8 { padding-inline-start }`), or they silently win over the components.
13. **`dir="auto"` with padding or positioning:** logical padding follows the element's own direction, so
    put `dir="auto"` on an inner span and keep the padded or positioned box in the page direction.
14. **Stays left-to-right:** the diagram canvas (`GpuDiagramCanvas.tsx`, exempt from the class rule), code,
    `kbd`, CodeMirror and `font-mono` text (handled in `src/globals.css`), file trees. User text follows its own
    direction: inputs do so through CSS; displayed names and chat messages use `dir="auto"`.

## Validation

- `pnpm type-check`, `pnpm lint`, `pnpm i18n:check` (0 errors; missing translations are warnings), `pnpm build`.
- Browser (`pnpm dev`): switch to the dev-only **accented** pseudo-language in Preferences → Appearance; any
  interface text still in plain English was not moved into a translation file. Switch to **Pseudo RTL** to
  check the mirrored layout. Then check one real language with long words (German) for overflow.
- New translation folders created while the dev server runs are only picked up after `src/i18n/index.ts`
  changes (touch it) or a restart.
