---
name: migration-codegen
description: Change framework code generation (models and migrations) for Laravel, Doctrine, TypeORM, Drizzle, MikroORM, AdonisJS Lucid, Django, GORM, Goravel, Laravel Go or Laravel Rust, or the Generate Code dialog. Use when modifying generators, foreign keys, indexes, naming, type mapping, or migration artifacts.
---

# Framework Code Generation

## Read First

- `src/lib/codegen/core/`: the shared pipeline every generator uses.
  - `schema.ts` turns a `Diagram` into a `CgSchema`. It orders tables so referenced ones come first, resolves
    foreign-key direction and composite columns from edges, marks foreign keys that close a cycle as `deferred`,
    and types defaults (`CgDefault`).
  - `relations.ts` names belongsTo / hasMany / hasOne relations for models.
  - `sql.ts` and `sql-plan.ts` build raw-SQL migrations from the diagram's SQL exporter (TypeORM, MikroORM,
    Doctrine, Drizzle, golang-migrate).
  - `run.ts` (`runCodegen`) applies the table-naming option, then calls the target. `target.ts` defines
    `CodegenTarget`, its options and `CodegenRunOptions`.
- `src/lib/codegen/laravel-family/`: one schema-builder model (`blueprint.ts`) with printers for Laravel (PHP),
  Goravel, Laravel Go and Laravel Rust (`printers.ts`), and migration planning (`plan.ts`).
- `src/lib/codegen/<framework>/generator.ts`: one `CodegenTarget` per framework, listed in `src/lib/codegen/registry.ts`.
- `src/lib/codegen/document/`: MongoDB and Firestore targets (`kind: "document"`). They read `ctx.docSchema`
  (`schema.ts`: collections, nested `DocField`s, references from `column.ref`, indexes, Firestore paths),
  never `CgSchema`; "migrations" means setup files (indexes) for them, and there are no foreign keys.
  `common.ts` names embedded types and relations; `readme.ts` writes their README.
- `src/components/codegen/CodeGenerationPanel.tsx`: the dialog view (framework rail, options, file preview, zip).
- `src/workers/codegen.worker.ts` and `src/lib/codegen/worker-client.ts`: generation runs off the main thread.
  Everything a generator imports must stay worker-safe: no store, DOM, or `window` access.
- `src/lib/exporter/sql-dbml-json-exporter.ts`: the SQL that raw-SQL migrations reuse.

## Change Rules

1. Generators read `CgSchema`, never edges or handles directly. Resolve columns with `columnIdFromHandle` in
   `core/schema.ts`; never use `split("-")[0]`: column IDs may contain hyphens.
2. Edge direction: importers store the table that holds the foreign key as the edge source (many-to-one). A
   one-to-many edge points from the referenced table. Keep `resolveForeignKey` the single place that decides.
3. Respect `ctx.options`: `models`, `migrations`, and `foreignKeys` (constraints in migrations only; model
   relations stay). Respect `deferred` foreign keys: add them in a later migration or operation.
4. A new framework is a new `CodegenTarget` registered in `registry.ts`, with `supportedDbTypes`, a README via
   `readmeFile`, and an icon in `FrameworkIcon.tsx`. Mark pre-1.0 frameworks with `badge: "Beta"` and pin the
   version in the README notes.
5. Laravel Go and Laravel Rust migrations are forward-only (no down). Laravel Go migrations must be registered
   in a list; Goravel's in `bootstrap/migrations.go`. Unsupported builder calls become `// TODO` comments.
6. The project's TypeScript settings are strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`):
   use `first()` for list heads and `?: T | undefined` for optional fields.
7. Treat output as a candidate artifact. Do not claim a migration runs without executing it against the
   framework or database.

## Verification

- Generate every target for an empty diagram and for one with a composite primary key, a composite foreign
  key, a self-reference, a cycle between two tables, a one-to-one edge, enums, defaults (literal and
  `CURRENT_TIMESTAMP`), indexes, and hyphenated or spaced names, on MySQL, PostgreSQL, SQLite and SQL Server
  where supported.
- Syntax-check the output: `php -l`, `gofmt -l -e`, `rustfmt --emit stdout`, `python -m py_compile`, and the
  TypeScript compiler's `transpileModule` diagnostics. Run raw-SQL migrations (up, down, up) against a
  throwaway database when one is available.
- Keep large diagrams fast: profile against `samples/postgres-5000-tables.sql` (every target should stay within
  seconds). Avoid per-table SQL exports or per-table scans of `schema.tables`; use `tableById` and the caches.
- Run `pnpm type-check`, `pnpm lint` and `pnpm build`, and open File → Generate Code… in the browser.
