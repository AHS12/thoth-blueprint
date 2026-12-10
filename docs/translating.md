# Translating ThothBlueprint

ThothBlueprint's interface is available in English, Bangla (বাংলা), German (Deutsch), French (Français),
Arabic (العربية) and Persian (فارسی). Arabic and Persian use a right-to-left layout. People pick the language from
**Language** in the gallery and editor settings menus, in **Preferences → Appearance → Language**, or with
"Language" in the command palette. "Match browser" (the
default) uses the first browser language we have.

Only interface text is translated. Keyboard shortcuts, digits (always 0–9), code, SQL and DBML, product and
framework names, generated files and schema names stay as they are.

## Where the text lives

```
src/locales/
  en/<namespace>.json    English, the source. Every other language is checked against it.
  bn/ de/ fr/ ar/ fa/    One folder per language, the same file names and keys as en/.
src/i18n/locales.ts      The language list: name, own name, text direction, reviewed flag.
```

Files are [i18next JSON v4](https://www.i18next.com/misc/json-format): nested objects of strings. A missing or
empty translation shows the English text, so a partly translated language still works.

## Fix or improve a translation

1. Edit the string in `src/locales/<code>/<namespace>.json`. Search `src/locales/en/` for the English text to
   find the key; search the code for the key to see where it is used.
2. Keep everything inside `{{ }}` exactly as it is (`{{count}}`, `{{name, bdi}}`, `{{count, number}}`); you may
   move it within the sentence. Keep tags such as `<kbd>…</kbd>`, `<strong>…</strong>` or `<0>…</0>` and
   translate the text between them.
3. Run `pnpm i18n:check`.

## Plurals

English has `key_one` and `key_other`. Each language writes the forms it uses
(`Intl.PluralRules(code).resolvedOptions().pluralCategories`):

| Language | Forms |
|---|---|
| Bangla, German, Persian | `_one`, `_other` |
| French | `_one`, `_many`, `_other` |
| Arabic | `_zero`, `_one`, `_two`, `_few`, `_many`, `_other` |

`pnpm i18n:check` reports a missing form as a warning and a form the language doesn't use as an error.

## Add a language

1. Add it to `LOCALES` in `src/i18n/locales.ts` with `dir: "rtl"` for right-to-left scripts and
   `reviewed: false`.
2. Copy `src/locales/en/` to `src/locales/<code>/` (without `index.ts`) and translate the values.
3. If `date-fns` needs a locale for it, add it to `DATE_LOCALES` in `src/i18n/format.ts`.
4. Run `pnpm i18n:check` and check the app in the browser (below).

The language appears in the picker as soon as its folder exists. Each language is a separate file the app
loads when it is chosen; the offline cache keeps it.

## Reviewed or Beta

Translations drafted by machine are listed as **Beta** in the picker. Once a fluent speaker has reviewed a
language, set `reviewed: true` for it in `src/i18n/locales.ts` in the same pull request.

## Check your work

- `pnpm i18n:check`: keys, placeholders, tags and plural forms against English; prints how complete each
  language is. Errors fail CI; missing translations are warnings.
- `pnpm dev`, then pick the language in Preferences. Look at the gallery, the editor menus and sidebar,
  Preferences, Export and Generate Code, and a few toasts. Long words (German) can overflow buttons; Bangla
  vowel signs need line height.
- Development builds also offer two test languages: **accented**, which shows any text still hard-coded in
  English, and **Pseudo RTL**, which shows the right-to-left layout with English text.
