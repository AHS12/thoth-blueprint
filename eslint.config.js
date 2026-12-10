import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import i18next from "eslint-plugin-i18next";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "dev-dist", "tailwind.config.*"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_"
        }
      ],
    },
  },
  // Interface text goes through i18n (src/locales). This stops new hard-coded text in JSX; strings
  // passed to functions, technical props, product names, key chips and separators are not text.
  {
    files: ["src/components/**/*.tsx", "src/pages/**/*.tsx"],
    ignores: ["src/components/ui/**", "src/components/icons/**"],
    plugins: { i18next },
    rules: {
      "i18next/no-literal-string": [
        "error",
        {
          mode: "jsx-only",
          "jsx-attributes": {
            exclude: [
              "className", "data-.*", "variant", "size", "type", "key", "id", "to", "href", "asChild", "side", "align",
              "dir", "lang", "value", "name", "role", "htmlFor", "autoComplete", "as", "placement", "rel", "target",
              "sideOffset", "orientation", "inputMode", "src", "theme", "mode", "language", "defaultValue", "i18nKey",
              "ns", "tabIndex", "position", "pattern", "accept", "spellCheck", "autoCapitalize", "autoCorrect",
              "loading", "shortcut", "direction", "autoSaveId", "selectionMode", "noun", "entityNoun",
              "aria-keyshortcuts", "aria-describedby", "aria-labelledby", "aria-controls", "aria-current",
              "aria-live", "aria-hidden", "width", "height", "style", "step", "min", "max",
            ],
          },
          callees: { exclude: [".*"] },
          words: {
            exclude: ["[0-9!-/:-@[-`{-~·→←↑↓…\\s]+", "[A-Z_-]+", "ThothBlueprint", "Thoth Blueprint", "Esc", "Enter"],
          },
        },
      ],
    },
  },
  // Separate config for UI components
  {
    files: ["**/components/ui/**/*.{ts,tsx}"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
)