# ThothBlueprint — Claude instructions

The repository's agent guide lives in `.AGENTS.md` and is shared by every coding agent.
It is imported here so Claude loads it automatically; edit that file, not this one.

@.AGENTS.md

## Skills

Task-specific guidance lives in `.agents/skills/<name>/SKILL.md`. These are not auto-loaded.
Before changing code in one of the areas below, read the matching file in full and follow it.
If a task spans several areas, read each one.

| Skill | Read it when the task touches | File |
|---|---|---|
| `diagram-editor` | The diagram editor canvas (Thoth Flow): tables, notes, zones, relationships, selection, locking, layout, keyboard, viewport | `.agents/skills/diagram-editor/SKILL.md` |
| `import-export` | SQL / SQLite / SQL Server / DBML / JSON / Mermaid / SVG import or export, adding a dialect, parser or exporter behaviour | `.agents/skills/import-export/SKILL.md` |
| `migration-codegen` | Framework models/migrations (Laravel, Doctrine, TypeORM, Drizzle, MikroORM, Adonis, Django, GORM, Goravel, Laravel Go/Rust), the Generate Code dialog, foreign keys, indexes, naming | `.agents/skills/migration-codegen/SKILL.md` |
| `persistence` | Dexie schemas, IndexedDB, store synchronisation, backups, trash, restore, checkpoints | `.agents/skills/persistence/SKILL.md` |
| `ai-assistant` | The schema AI assistant: providers, credentials, context building, streamed patches, retries, validation | `.agents/skills/ai-assistant/SKILL.md` |
| `pwa-release` | Vite config, service worker, offline fallback, caching, Docker, Vercel, versioning, release distribution | `.agents/skills/pwa-release/SKILL.md` |
| `i18n` | Any text a user reads (labels, buttons, menus, dialogs, toasts, errors), translations in `src/locales`, adding a language, right-to-left layout and left/right Tailwind classes | `.agents/skills/i18n/SKILL.md` |

## Commands

- `pnpm type-check` — TypeScript, the same check CI runs
- `pnpm lint` — ESLint; also runs in the pre-commit hook
- `pnpm build` — type-check, lint, then the Vite build; also runs in the pre-push hook
- `pnpm i18n:check` — translation keys, placeholders and plural forms, and no left/right classes in components (CI runs it)
- `pnpm dev` — dev server on port 8080

There is no test runner in this repository. Verify parser and exporter changes against the
sample scripts in `samples/` (git-ignored, so they may not exist on a fresh clone) and in the browser.
